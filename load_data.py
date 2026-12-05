
import sqlite3
from pathlib import Path

import pandas as pd

BASE = Path(__file__).resolve().parent
DATA = BASE / "data"
DB = BASE / "retail.db"
SCHEMA = """
DROP TABLE IF EXISTS sales;
DROP TABLE IF EXISTS exchange_rates;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS stores;

CREATE TABLE stores (
    store_key INTEGER PRIMARY KEY, country TEXT, state TEXT,
    square_meters REAL, open_date TEXT);

CREATE TABLE products (
    product_key INTEGER PRIMARY KEY, product_name TEXT, brand TEXT, color TEXT,
    unit_cost_usd REAL, unit_price_usd REAL,
    subcategory_key INTEGER, subcategory TEXT, category_key INTEGER, category TEXT);

CREATE TABLE customers (
    customer_key INTEGER PRIMARY KEY, gender TEXT, name TEXT, city TEXT,
    state_code TEXT, state TEXT, zip_code TEXT, country TEXT, continent TEXT, birthday TEXT);

CREATE TABLE sales (
    order_number INTEGER, line_item INTEGER, order_date TEXT, delivery_date TEXT,
    customer_key INTEGER REFERENCES customers(customer_key),
    store_key INTEGER REFERENCES stores(store_key),
    product_key INTEGER REFERENCES products(product_key),
    quantity INTEGER, currency_code TEXT,
    PRIMARY KEY (order_number, line_item));

CREATE TABLE exchange_rates (
    date TEXT, currency TEXT, exchange REAL,
    PRIMARY KEY (date, currency));

CREATE INDEX idx_sales_date    ON sales(order_date);
CREATE INDEX idx_sales_store   ON sales(store_key);
CREATE INDEX idx_sales_product ON sales(product_key);

DROP VIEW IF EXISTS sales_detail;
CREATE VIEW sales_detail AS
SELECT s.order_number, s.order_date, s.delivery_date, s.quantity,
       st.store_key, st.country AS store_country, st.state AS store_state,
       p.product_name, p.brand, p.category, p.subcategory,
       s.quantity * p.unit_price_usd                     AS revenue_usd,
       s.quantity * (p.unit_price_usd - p.unit_cost_usd) AS profit_usd
FROM sales s
JOIN stores   st ON st.store_key  = s.store_key
JOIN products p  ON p.product_key = s.product_key;
"""


def read_csv(name):
    try:
        df = pd.read_csv(DATA / f"{name}.csv", encoding="utf-8", dtype={"Zip Code": str})
    except UnicodeDecodeError:
        df = pd.read_csv(DATA / f"{name}.csv", encoding="cp1252", dtype={"Zip Code": str})
    df.columns = [c.strip().replace("Key", " Key").strip().lower().replace(" ", "_")
                  for c in df.columns]
    return df


def main():
    tables = {t: read_csv(f) for t, f in [
        ("stores", "Stores"), ("products", "Products"), ("customers", "Customers"),
        ("sales", "Sales"), ("exchange_rates", "Exchange_Rates")]}
    for col in ("unit_cost_usd", "unit_price_usd"):
        tables["products"][col] = (tables["products"][col]
                                   .str.replace(r"[$,\s]", "", regex=True).astype(float))

    for table, cols in {"stores": ["open_date"], "customers": ["birthday"],
                        "sales": ["order_date", "delivery_date"],
                        "exchange_rates": ["date"]}.items():
        for col in cols:
            tables[table][col] = pd.to_datetime(
                tables[table][col], format="%m/%d/%Y").dt.strftime("%Y-%m-%d")

    con = sqlite3.connect(DB)
    con.executescript(SCHEMA)
    for name, df in tables.items():
        df.to_sql(name, con, if_exists="append", index=False)
        print(f"{name:15s} {len(df):>7,} rows")
    con.commit()

    broken = con.execute("PRAGMA foreign_key_check").fetchall()
    print("Broken foreign keys:", len(broken))
    con.close()
    print("Created", DB)


if __name__ == "__main__":
    main()
