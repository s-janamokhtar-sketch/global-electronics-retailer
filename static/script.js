const chartRoots = {};
const palette = [0x13a89e, 0x4776c7, 0x7653c6, 0x17b995, 0xefa94a, 0xe16c73, 0x3c9bc9, 0x8a9db2, 0x6eac5b, 0xc274b8].map((color) => am5.color(color));

function formatMoney(value, compact = false) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: compact ? "compact" : "standard",
    maximumFractionDigits: compact ? 1 : 0
  }).format(value || 0);
}

function setStatus(message, isError = false) {
  const status = document.getElementById("status");
  status.textContent = message;
  status.classList.toggle("error", isError);
  status.setAttribute("role", isError ? "alert" : "status");
}

async function getJson(url, parameters) {
  const query = new URLSearchParams(parameters || {}).toString();
  const response = await fetch(query ? `${url}?${query}` : url);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `The request to ${url} failed.`);
  return payload;
}

async function fillFilterOptions() {
  const options = await getJson("/api/options");
  [["yearFilter", options.years], ["countryFilter", options.countries], ["marketCountryFilter", options.market_countries], ["categoryFilter", options.categories]].forEach(([id, values]) => {
    const select = document.getElementById(id);
    values.forEach((value) => select.add(new Option(value, value)));
  });
}

function createChartRoot(id) {
  if (chartRoots[id]) chartRoots[id].dispose();
  const root = am5.Root.new(id);
  root.setThemes([am5themes_Animated.new(root)]);
  chartRoots[id] = root;
  return root;
}

function addAxisTitle(chart, root, text, side) {
  const container = side === "top" ? chart.topAxesContainer : chart.bottomAxesContainer;
  container.children.push(am5.Label.new(root, {
    text,
    fontSize: 10,
    fontWeight: "600",
    fill: am5.color(0x667b90),
    x: am5.percent(50),
    centerX: am5.percent(50),
    textAlign: "center",
    paddingTop: 3,
    paddingBottom: 3
  }));
}

function attachBarFilter(series, field, setter) {
  series.columns.template.setAll({ cursorOverStyle: "pointer" });
  series.columns.template.events.on("click", (event) => {
    const record = event.target.dataItem?.dataContext;
    if (record && record[field] !== undefined) setter(record[field]);
  });
}

function addHorizontalBarChart({ id, rows, categoryField, valueField, filterSetter, colorIndex = 1, productLabels = false, minimumHeight = 235 }) {
  const element = document.getElementById(id);
  element.style.height = `${minimumHeight}px`;
  const root = createChartRoot(id);
  const chart = root.container.children.push(am5xy.XYChart.new(root, {
    panX: false,
    panY: false,
    wheelX: "none",
    wheelY: "none",
    layout: root.verticalLayout
  }));
  const labelAreaWidth = productLabels
    ? Math.min(300, Math.max(190, element.clientWidth * 0.34))
    : Math.min(185, Math.max(140, element.clientWidth * 0.31));
  chart.leftAxesContainer.set("width", labelAreaWidth);
  const categoryRenderer = am5xy.AxisRendererY.new(root, { inversed: true, minGridDistance: 12 });
  categoryRenderer.labels.template.setAll(productLabels ? {
    fontSize: 10.5,
    maxWidth: labelAreaWidth - 12,
    oversizedBehavior: "truncate",
    paddingRight: 8,
    tooltipText: "{category}",
    forceHidden: false
  } : {
    fontSize: 10.5,
    maxWidth: labelAreaWidth - 12,
    oversizedBehavior: "truncate",
    paddingRight: 8,
    forceHidden: false
  });
  const categoryAxis = chart.yAxes.push(am5xy.CategoryAxis.new(root, { categoryField, renderer: categoryRenderer }));
  categoryAxis.data.setAll(rows);
  categoryAxis.labelsContainer.set("tooltip", am5.Tooltip.new(root, {}));
  categoryRenderer.labels.template.setAll({ interactive: true, tooltipText: "{category}" });
  categoryRenderer.labels.template.setup = (target) => {
    target.set("background", am5.Rectangle.new(root, { fill: am5.color(0xffffff), fillOpacity: 0 }));
  };
  addAxisTitle(chart, root, productLabels ? "Product" : categoryField === "country" ? "Country" : "Category", "top");
  const valueRenderer = am5xy.AxisRendererX.new(root, { minGridDistance: 70 });
  valueRenderer.labels.template.setAll({ fontSize: 9, paddingTop: 5 });
  const valueAxis = chart.xAxes.push(am5xy.ValueAxis.new(root, { min: 0, numberFormat: "$#a", renderer: valueRenderer }));
  addAxisTitle(chart, root, "Revenue (USD)", "bottom");
  const series = chart.series.push(am5xy.ColumnSeries.new(root, {
    name: "Revenue",
    xAxis: valueAxis,
    yAxis: categoryAxis,
    valueXField: valueField,
    categoryYField: categoryField,
    tooltip: am5.Tooltip.new(root, { labelText: "{categoryY}: ${valueX.formatNumber('#,###')}" })
  }));
  series.columns.template.setAll({
    height: am5.percent(64),
    cornerRadiusTR: 5,
    cornerRadiusBR: 5,
    strokeOpacity: 0,
    fill: palette[colorIndex]
  });
  series.data.setAll(rows);
  if (filterSetter) attachBarFilter(series, categoryField, filterSetter);
  chart.appear(350, 60);
  return chart;
}

function addMonthlyChart(rows, metric) {
  const root = createChartRoot("monthlyChart");
  const chart = root.container.children.push(am5xy.XYChart.new(root, { panX: false, panY: false, wheelX: "none", wheelY: "none" }));
  const compactRows = rows.map((row) => {
    const [year, month] = row.month.split("-");
    const monthName = new Date(Date.UTC(Number(year), Number(month) - 1, 1)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
    return { ...row, monthLabel: `${monthName} ${year}` };
  });
  const xAxis = chart.xAxes.push(am5xy.CategoryAxis.new(root, {
    categoryField: "monthLabel",
    renderer: am5xy.AxisRendererX.new(root, { minGridDistance: 58 })
  }));
  xAxis.get("renderer").labels.template.setAll({ fontSize: 11, paddingTop: 6 });
  xAxis.data.setAll(compactRows);
  addAxisTitle(chart, root, "Month", "bottom");
  const yAxis = chart.yAxes.push(am5xy.ValueAxis.new(root, {
    min: 0,
    numberFormat: "$#a",
    renderer: am5xy.AxisRendererY.new(root, { minGridDistance: 42 })
  }));
  yAxis.get("renderer").labels.template.setAll({ fontSize: 10, paddingRight: 6 });
  addAxisTitle(chart, root, `${metric === "revenue" ? "Revenue" : "Profit"} (USD)`, "top");
  const series = chart.series.push(am5xy.LineSeries.new(root, {
    name: metric === "revenue" ? "Revenue" : "Profit",
    xAxis,
    yAxis,
    valueYField: metric,
    categoryXField: "monthLabel",
    stroke: metric === "revenue" ? palette[0] : palette[2],
    fill: metric === "revenue" ? palette[0] : palette[2],
    tooltip: am5.Tooltip.new(root, { labelText: "{categoryX}: ${valueY.formatNumber('#,###')}" })
  }));
  series.strokes.template.setAll({ strokeWidth: 3 });
  series.fills.template.setAll({ visible: true, fillOpacity: 0.12 });
  series.data.setAll(compactRows);
  chart.set("cursor", am5xy.XYCursor.new(root, { behavior: "none" }));
  chart.appear(350, 60);
}

function addChannelChart(rows, setChannelFilter) {
  const root = createChartRoot("channelChart");
  const chart = root.container.children.push(am5percent.PieChart.new(root, { layout: root.verticalLayout, innerRadius: am5.percent(58) }));
  const series = chart.series.push(am5percent.PieSeries.new(root, {
    valueField: "revenue",
    categoryField: "channel",
    legendLabelText: "{category}",
    legendValueText: "{valuePercentTotal.formatNumber('0.0p')}",
    tooltip: am5.Tooltip.new(root, { labelText: "{category}: ${value.formatNumber('#,###')}" })
  }));
  series.get("colors").set("colors", [palette[0], palette[1]]);
  series.labels.template.setAll({ forceHidden: true });
  series.slices.template.setAll({ stroke: am5.color(0xffffff), strokeWidth: 3, cursorOverStyle: "pointer" });
  series.slices.template.events.on("click", (event) => {
    const channel = event.target.dataItem?.dataContext?.channel;
    if (channel) setChannelFilter(channel);
  });
  series.data.setAll(rows);
  const legend = chart.children.push(am5.Legend.new(root, {
    centerX: am5.percent(50),
    x: am5.percent(50),
    layout: root.horizontalLayout,
    marginTop: -4,
    fontSize: 10
  }));
  legend.data.setAll(series.dataItems);
  chart.appear(350, 60);
}

function addCategoryFinancialsChart(rows, setCategoryFilter) {
  const root = createChartRoot("categoryFinancialsChart");
  const chart = root.container.children.push(am5xy.XYChart.new(root, { panX: false, panY: false, wheelX: "none", wheelY: "none" }));
  const xAxis = chart.xAxes.push(am5xy.CategoryAxis.new(root, {
    categoryField: "category",
    renderer: am5xy.AxisRendererX.new(root, { minGridDistance: 28 })
  }));
  xAxis.get("renderer").labels.template.setAll({
    rotation: -25,
    centerY: am5.p50,
    centerX: am5.p100,
    fontSize: 11,
    oversizedBehavior: "truncate",
    maxWidth: 115,
    tooltipText: "{category}",
    paddingTop: 8
  });
  xAxis.data.setAll(rows);
  xAxis.labelsContainer.set("tooltip", am5.Tooltip.new(root, {}));
  xAxis.get("renderer").labels.template.setAll({ interactive: true, tooltipText: "{category}" });
  xAxis.get("renderer").labels.template.setup = (target) => {
    target.set("background", am5.Rectangle.new(root, { fill: am5.color(0xffffff), fillOpacity: 0 }));
  };
  addAxisTitle(chart, root, "Category", "bottom");
  const yAxis = chart.yAxes.push(am5xy.ValueAxis.new(root, {
    min: 0,
    numberFormat: "$#a",
    renderer: am5xy.AxisRendererY.new(root, { minGridDistance: 42 })
  }));
  yAxis.get("renderer").labels.template.setAll({ fontSize: 10, paddingRight: 6 });
  addAxisTitle(chart, root, "Revenue and profit (USD)", "top");
  const revenueSeries = chart.series.push(am5xy.ColumnSeries.new(root, {
    name: "Revenue", xAxis, yAxis, valueYField: "revenue", categoryXField: "category", clustered: true,
    tooltip: am5.Tooltip.new(root, { labelText: "Revenue: ${valueY.formatNumber('#,###')}" })
  }));
  revenueSeries.columns.template.setAll({ width: am5.percent(58), fill: palette[1], stroke: palette[1], cornerRadiusTL: 4, cornerRadiusTR: 4 });
  const profitSeries = chart.series.push(am5xy.ColumnSeries.new(root, {
    name: "Profit", xAxis, yAxis, valueYField: "profit", categoryXField: "category", clustered: true,
    tooltip: am5.Tooltip.new(root, { labelText: "Profit: ${valueY.formatNumber('#,###')}" })
  }));
  profitSeries.columns.template.setAll({ width: am5.percent(58), fill: palette[3], stroke: palette[3], cornerRadiusTL: 4, cornerRadiusTR: 4 });
  [revenueSeries, profitSeries].forEach((series) => {
    series.data.setAll(rows);
    attachBarFilter(series, "category", setCategoryFilter);
  });
  chart.appear(350, 60);
}

// Stack the five leading categories across the five leading customer markets; less common categories are grouped as Other.
function addMarketDemandChart(payload, setMarketFilter) {
  const root = createChartRoot("marketDemandChart");
  if (!payload.countries.length) {
    root.container.children.push(am5.Label.new(root, {
      text: "No customer-market data matches these filters.",
      x: am5.percent(50),
      y: am5.percent(50),
      centerX: am5.percent(50),
      centerY: am5.percent(50),
      fill: am5.color(0x75899e),
      fontSize: 13
    }));
    return;
  }
  const chart = root.container.children.push(am5xy.XYChart.new(root, {
    panX: false,
    panY: false,
    wheelX: "none",
    wheelY: "none",
    layout: root.verticalLayout
  }));

  const categoryRenderer = am5xy.AxisRendererY.new(root, { inversed: true, minGridDistance: 24 });
  categoryRenderer.labels.template.setAll({ fontSize: 11, paddingRight: 8 });
  const countryAxis = chart.yAxes.push(am5xy.CategoryAxis.new(root, {
    categoryField: "country",
    renderer: categoryRenderer
  }));
  countryAxis.data.setAll(payload.countries);
  addAxisTitle(chart, root, "Customer country", "top");

  const revenueRenderer = am5xy.AxisRendererX.new(root, { minGridDistance: 70 });
  revenueRenderer.labels.template.setAll({ fontSize: 10, paddingTop: 5 });
  const revenueAxis = chart.xAxes.push(am5xy.ValueAxis.new(root, {
    min: 0,
    numberFormat: "$#a",
    renderer: revenueRenderer
  }));
  addAxisTitle(chart, root, "Total revenue (USD)", "bottom");

  payload.categories.forEach((category, index) => {
    const series = chart.series.push(am5xy.ColumnSeries.new(root, {
      name: category,
      xAxis: revenueAxis,
      yAxis: countryAxis,
      valueXField: category,
      categoryYField: "country",
      stacked: true,
      tooltip: am5.Tooltip.new(root, {
        labelText: `${category}: {valueX.formatNumber('$#,###')}`
      })
    }));
    series.columns.template.setAll({
      height: am5.percent(68),
      fill: palette[(index + 1) % palette.length],
      stroke: am5.color(0xffffff),
      strokeWidth: 1,
      cursorOverStyle: "pointer"
    });
    series.data.setAll(payload.countries);
    attachBarFilter(series, "country", setMarketFilter);
  });

  const legend = chart.children.push(am5.Legend.new(root, {
    centerX: am5.percent(50),
    x: am5.percent(50),
    layout: root.horizontalLayout,
    marginTop: 2,
    marginBottom: 2,
    fontSize: 10,
    maxWidth: am5.percent(100),
    useDefaultMarker: true
  }));
  legend.data.setAll(chart.series.values);
  chart.appear(350, 60);
}

function addYearlyRevenueChart(rows, setYearFilter) {
  const root = createChartRoot("yearlyRevenueChart");
  const chart = root.container.children.push(am5xy.XYChart.new(root, { panX: false, panY: false, wheelX: "none", wheelY: "none" }));
  const xAxis = chart.xAxes.push(am5xy.CategoryAxis.new(root, {
    categoryField: "year",
    renderer: am5xy.AxisRendererX.new(root, { minGridDistance: 34 })
  }));
  xAxis.get("renderer").labels.template.setAll({ fontSize: 11, paddingTop: 6 });
  xAxis.data.setAll(rows);
  addAxisTitle(chart, root, "Year", "bottom");
  const yAxis = chart.yAxes.push(am5xy.ValueAxis.new(root, {
    min: 0,
    numberFormat: "$#a",
    renderer: am5xy.AxisRendererY.new(root, { minGridDistance: 42 })
  }));
  yAxis.get("renderer").labels.template.setAll({ fontSize: 10, paddingRight: 6 });
  addAxisTitle(chart, root, "Revenue (USD)", "top");
  const series = chart.series.push(am5xy.ColumnSeries.new(root, {
    name: "Revenue", xAxis, yAxis, valueYField: "revenue", categoryXField: "year",
    tooltip: am5.Tooltip.new(root, { labelText: "{categoryX}: ${valueY.formatNumber('#,###')}" })
  }));
  series.columns.template.setAll({ width: am5.percent(58), cornerRadiusTL: 5, cornerRadiusTR: 5, cursorOverStyle: "pointer" });
  series.columns.template.adapters.add("fill", (fill, target) => palette[((target.dataItem?.index || 0) + 1) % palette.length]);
  series.columns.template.adapters.add("stroke", (stroke, target) => palette[((target.dataItem?.index || 0) + 1) % palette.length]);
  series.columns.template.events.on("click", (event) => {
    const year = event.target.dataItem?.dataContext?.year;
    if (year) setYearFilter(year);
  });
  series.data.setAll(rows);
  chart.appear(350, 60);
}

function readFilters() {
  return {
    year: document.getElementById("yearFilter").value,
    country: document.getElementById("countryFilter").value,
    market_country: document.getElementById("marketCountryFilter").value,
    channel: document.getElementById("channelFilter").value,
    category: document.getElementById("categoryFilter").value
  };
}

function setFilter(id, value) {
  document.getElementById(id).value = value;
  refreshDashboard();
}

// This refresh handler acts as the dashboard callback for every filter and updates the KPIs and dependent charts together.
async function refreshDashboard() {
  try {
    setStatus("Updating dashboard…");
    const filters = readFilters();
    const [overview, productData, financialData, yearData, marketDemandData] = await Promise.all([
      getJson("/api/dashboard", filters),
      getJson("/api/products", filters),
      getJson("/api/category-financials", filters),
      getJson("/api/yearly-revenue", filters),
      getJson("/api/market-demand", filters)
    ]);
    document.getElementById("revenueKpi").textContent = formatMoney(overview.totals.revenue, true);
    document.getElementById("profitKpi").textContent = formatMoney(overview.totals.profit, true);
    document.getElementById("ordersKpi").textContent = Number(overview.totals.orders).toLocaleString("en-US");
    document.getElementById("unitsKpi").textContent = Number(overview.totals.units).toLocaleString("en-US");
    const metric = document.querySelector('input[name="trendMetric"]:checked')?.value || "revenue";
    addMonthlyChart(overview.monthly, metric);
    addChannelChart(overview.channels, (channel) => setFilter("channelFilter", channel === "Online" ? "online" : "store"));
    addHorizontalBarChart({
      id: "categoryChart", rows: overview.categories, categoryField: "category", valueField: "revenue", colorIndex: 2,
      filterSetter: (value) => setFilter("categoryFilter", value)
    });
    addHorizontalBarChart({
      id: "countryChart", rows: overview.countries, categoryField: "country", valueField: "revenue", colorIndex: 0,
      filterSetter: (value) => value === "Online (no store)"
        ? setFilter("channelFilter", "online")
        : setFilter("countryFilter", value)
    });
    addYearlyRevenueChart(yearData.years, (value) => setFilter("yearFilter", value));
    addHorizontalBarChart({
      id: "productsChart", rows: productData.products, categoryField: "product_name", valueField: "revenue",
      colorIndex: 4, productLabels: true, minimumHeight: 250
    });
    addCategoryFinancialsChart(financialData.categories, (value) => setFilter("categoryFilter", value));
    addMarketDemandChart(marketDemandData, (value) => setFilter("marketCountryFilter", value));
    setStatus("Dashboard updated. Click a chart item to filter the results.");
  } catch (error) {
    setStatus(`${error.message} Check that Flask is running and you are connected to the internet.`, true);
  }
}

function resetFilters() {
  ["yearFilter", "countryFilter", "marketCountryFilter", "channelFilter", "categoryFilter"].forEach((id) => {
    document.getElementById(id).value = "all";
  });
  document.querySelector('input[name="trendMetric"][value="revenue"]').checked = true;
  refreshDashboard();
}

function attachControlEvents() {
  ["yearFilter", "countryFilter", "marketCountryFilter", "channelFilter", "categoryFilter"].forEach((id) => {
    document.getElementById(id).addEventListener("change", refreshDashboard);
  });
  document.querySelectorAll('input[name="trendMetric"]').forEach((input) => input.addEventListener("change", refreshDashboard));
  document.getElementById("resetFilters").addEventListener("click", resetFilters);
}

async function startDashboard() {
  if (typeof am5 === "undefined") {
    setStatus("amCharts 5 could not load. Check your internet connection and reload the page.", true);
    return;
  }
  try {
    await fillFilterOptions();
    attachControlEvents();
    await refreshDashboard();
  } catch (error) {
    setStatus(`${error.message} Check that Flask is running and you are connected to the internet.`, true);
  }
}

startDashboard();
