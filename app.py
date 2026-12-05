import os
import sqlite3
from contextlib import closing
from pathlib import Path
from flask import Flask, jsonify, render_template, request

BASE_DIR = Path(__file__).resolve().parent
DATABASE = BASE_DIR / "retail.db"
app = Flask(__name__)
def selected_filters():
    conditions = []
    parameters = []
    year = request.args.get("year", "all")
    country = request.args.get("country", "all")
    market_country = request.args.get("market_country", "all")
    channel = request.args.get("channel", "all")
    category = request.args.get("category", "all")

    if year != "all":
        conditions.append("substr(order_date, 1, 4) = ?")
        parameters.append(year)
    if country != "all":
        conditions.append("store_country = ?")
        parameters.append(country)
    if market_country != "all":
        conditions.append(
            "order_number IN (SELECT sales_market.order_number "
            "FROM sales AS sales_market "
            "JOIN customers AS customers_market "
            "ON customers_market.customer_key = sales_market.customer_key "
            "WHERE customers_market.country = ?)"
        )
        parameters.append(market_country)
    if channel == "online":
        conditions.append("store_key = 0")
    elif channel == "store":
        conditions.append("store_key <> 0")
    if category != "all":
        conditions.append("category = ?")
        parameters.append(category)

    return (" WHERE " + " AND ".join(conditions) if conditions else ""), parameters


def query_all(sql, parameters=()):
    with closing(sqlite3.connect(DATABASE)) as connection:
        connection.row_factory = sqlite3.Row
        return [dict(row) for row in connection.execute(sql, parameters).fetchall()]


def query_one(sql, parameters=()):
    with closing(sqlite3.connect(DATABASE)) as connection:
        connection.row_factory = sqlite3.Row
        row = connection.execute(sql, parameters).fetchone()
        return dict(row) if row is not None else {}


@app.get("/")
def home():
    return render_template("index.html")


@app.get("/api/options")
def options():
    try:
        years = query_all(
            "SELECT DISTINCT substr(order_date, 1, 4) AS value "
            "FROM sales_detail ORDER BY value"
        )
        countries = query_all(
            "SELECT DISTINCT store_country AS value FROM sales_detail "
            "WHERE store_key <> 0 ORDER BY value"
        )
        market_countries = query_all(
            "SELECT DISTINCT country AS value FROM customers "
            "WHERE country IS NOT NULL AND trim(country) <> '' ORDER BY value"
        )
        categories = query_all(
            "SELECT DISTINCT category AS value FROM sales_detail ORDER BY value"
        )
        return jsonify({
            "years": [row["value"] for row in years],
            "countries": [row["value"] for row in countries],
            "market_countries": [row["value"] for row in market_countries],
            "categories": [row["value"] for row in categories],
        })
    except sqlite3.Error:
        app.logger.exception("Could not load dashboard filter options")
        return jsonify({"error": "Filter options could not be loaded."}), 500


@app.get("/api/dashboard")
def dashboard_data():
    where_clause, parameters = selected_filters()
    try:
        totals = query_one(
            "SELECT COALESCE(SUM(revenue_usd), 0) AS revenue, "
            "COALESCE(SUM(profit_usd), 0) AS profit, "
            "COUNT(DISTINCT order_number) AS orders, "
            "COALESCE(SUM(quantity), 0) AS units "
            "FROM sales_detail" + where_clause,
            parameters,
        )
        monthly = query_all(
            "SELECT substr(order_date, 1, 7) AS month, "
            "ROUND(SUM(revenue_usd), 2) AS revenue, "
            "ROUND(SUM(profit_usd), 2) AS profit "
            "FROM sales_detail" + where_clause + " GROUP BY month ORDER BY month",
            parameters,
        )
        channels = query_all(
            "SELECT CASE WHEN store_key = 0 THEN 'Online' ELSE 'In-store' END AS channel, "
            "ROUND(SUM(revenue_usd), 2) AS revenue "
            "FROM sales_detail" + where_clause + " GROUP BY channel ORDER BY revenue DESC",
            parameters,
        )
        categories = query_all(
            "SELECT category, ROUND(SUM(revenue_usd), 2) AS revenue "
            "FROM sales_detail" + where_clause + " GROUP BY category ORDER BY revenue DESC",
            parameters,
        )
        countries = query_all(
            "SELECT CASE WHEN store_key = 0 THEN 'Online (no store)' "
            "ELSE store_country END AS country, ROUND(SUM(revenue_usd), 2) AS revenue "
            "FROM sales_detail" + where_clause + " GROUP BY country ORDER BY revenue DESC",
            parameters,
        )
        return jsonify({
            "totals": totals,
            "monthly": monthly,
            "channels": channels,
            "categories": categories,
            "countries": countries,
        })
    except sqlite3.Error:
        app.logger.exception("Could not load overview dashboard data")
        return jsonify({"error": "Overview chart data could not be loaded."}), 500


@app.get("/api/products")
def top_products():
    where_clause, parameters = selected_filters()
    try:
        products = query_all(
            "SELECT product_name, ROUND(SUM(revenue_usd), 2) AS revenue "
            "FROM sales_detail" + where_clause +
            " GROUP BY product_name ORDER BY revenue DESC LIMIT 10",
            parameters,
        )
        return jsonify({"products": products})
    except sqlite3.Error:
        app.logger.exception("Could not load top product data")
        return jsonify({"error": "Top products could not be loaded."}), 500


@app.get("/api/category-financials")
def category_financials():
    where_clause, parameters = selected_filters()
    try:
        rows = query_all(
            "SELECT category, ROUND(SUM(revenue_usd), 2) AS revenue, "
            "ROUND(SUM(profit_usd), 2) AS profit "
            "FROM sales_detail" + where_clause + " GROUP BY category ORDER BY revenue DESC",
            parameters,
        )
        return jsonify({"categories": rows})
    except sqlite3.Error:
        app.logger.exception("Could not load category financial data")
        return jsonify({"error": "Category revenue and profit could not be loaded."}), 500


@app.get("/api/yearly-revenue")
def yearly_revenue():
    where_clause, parameters = selected_filters()
    try:
        rows = query_all(
            "SELECT substr(order_date, 1, 4) AS year, "
            "ROUND(SUM(revenue_usd), 2) AS revenue "
            "FROM sales_detail" + where_clause + " GROUP BY year ORDER BY year",
            parameters,
        )
        return jsonify({"years": rows})
    except sqlite3.Error:
        app.logger.exception("Could not load yearly revenue data")
        return jsonify({"error": "Yearly revenue could not be loaded."}), 500


# Rank customer markets and categories in the current year, store-country, and channel context while preserving a five-market comparison.
@app.get("/api/market-demand")
def market_demand():
    conditions = []
    parameters = []
    year = request.args.get("year", "all")
    store_country = request.args.get("country", "all")
    channel = request.args.get("channel", "all")

    if year != "all":
        conditions.append("substr(s.order_date, 1, 4) = ?")
        parameters.append(year)
    if store_country != "all":
        conditions.append("st.country = ?")
        parameters.append(store_country)
    if channel == "online":
        conditions.append("s.store_key = 0")
    elif channel == "store":
        conditions.append("s.store_key <> 0")

    where_clause = " WHERE " + " AND ".join(conditions) if conditions else ""

    try:
        grouped = query_all(
            "SELECT c.country AS country, p.category AS category, "
            "ROUND(SUM(s.quantity * p.unit_price_usd), 2) AS revenue "
            "FROM sales AS s "
            "JOIN customers AS c ON c.customer_key = s.customer_key "
            "JOIN products AS p ON p.product_key = s.product_key "
            "JOIN stores AS st ON st.store_key = s.store_key" + where_clause +
            " GROUP BY c.country, p.category",
            parameters,
        )

        country_totals = {}
        for item in grouped:
            country_totals[item["country"]] = country_totals.get(item["country"], 0) + item["revenue"]

        top_countries = sorted(country_totals, key=country_totals.get, reverse=True)[:5]
        top_country_set = set(top_countries)
        category_totals = {}
        for item in grouped:
            if item["country"] in top_country_set:
                category_totals[item["category"]] = category_totals.get(item["category"], 0) + item["revenue"]
        top_categories = sorted(category_totals, key=category_totals.get, reverse=True)[:5]
        top_category_set = set(top_categories)
        category_fields = top_categories + ["Other"]
        chart_rows = []

        for country in top_countries:
            row = {"country": country, "Other": 0}
            for category in top_categories:
                row[category] = 0
            for item in grouped:
                if item["country"] != country:
                    continue
                if item["category"] in top_category_set:
                    row[item["category"]] = item["revenue"]
                else:
                    row["Other"] += item["revenue"]
            chart_rows.append(row)

        return jsonify({
            "categories": category_fields,
            "countries": chart_rows,
            "totals": {country: country_totals[country] for country in top_countries},
            "top_countries": top_countries,
        })
    except sqlite3.Error:
        app.logger.exception("Could not load country product-demand data")
        return jsonify({"error": "Country product-demand data could not be loaded."}), 500


@app.errorhandler(sqlite3.Error)
def handle_database_error(error):
    app.logger.exception("Unexpected SQLite error: %s", error)
    return jsonify({"error": "The dashboard could not read the sales database."}), 500


if __name__ == "__main__":
    debug_enabled = os.getenv("FLASK_DEBUG", "0").strip().lower() in {"1", "true", "yes"}
    app.run(host="127.0.0.1", port=5000, debug=debug_enabled)
