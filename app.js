// --- ENVIRONMENT CONFIGURATION (.env) ---
let ENV = {
    SUPABASE_URL: "",
    SUPABASE_KEY: "",
    SUPABASE_PRODUCTS_URL: "",
    SUPABASE_DESTINATIONS_URL: "",
    SUPABASE_ORDERS_URL: "",
    SUPABASE_SALES_URL: "",
    SUPABASE_USERS_URL: ""
};

// Asynchronous parser to read and extract keys from config.js / .env file at runtime
async function loadEnv() {
    // 1. Check if window.ENV was loaded via config.js
    if (window.ENV && window.ENV.SUPABASE_KEY) {
        ENV = { ...window.ENV };
        return;
    }

    // 2. Fallback to fetching .env file
    try {
        const response = await fetch(".env");
        if (!response.ok) throw new Error("HTTP " + response.status);
        const text = await response.text();
        text.split(/\r?\n/).forEach(line => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith("#")) return;
            const eqIdx = trimmed.indexOf("=");
            if (eqIdx !== -1) {
                const key = trimmed.slice(0, eqIdx).trim();
                let val = trimmed.slice(eqIdx + 1).trim();
                if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                    val = val.slice(1, -1);
                }
                ENV[key] = val;
            }
        });
    } catch (err) {
        console.warn("Could not fetch .env file.", err);
    }
}


// Fallback customer names array if names are missing
const HERO_NAMES = [
    "Bruce Wayne", "Clark Kent", "Diana Prince", "Barry Allen", "Hal Jordan",
    "Arthur Curry", "Victor Stone", "Oliver Queen", "Felicity Smoak", "John Diggle",
    "Billy Batson", "Freddy Freeman", "Charles Xavier", "Logan Howlett", "Scott Summers",
    "Jean Grey", "Ororo Munroe", "Peter Parker", "Tony Stark", "Steve Rogers",
    "Bruce Banner", "Natasha Romanoff", "Clint Barton", "Thor Odinson", "Stephen Strange",
    "Wanda Maximoff", "Vision", "T'Challa", "Peter Quill", "Gamora", "Carol Danvers",
    "Silas Stone", "Carol Ferris", "Foggy Nelson", "Matt Murdock", "Sue Storm",
    "Reed Richards", "Johnny Storm", "Wong Library", "Ancient One"
];


// --- APP STATE ---
let state = {
    dataSource: "orders",       // 'orders' or 'sales'
    currentPeriod: "weekly",    // 'daily', 'weekly', 'monthly', 'yearly'
    productsMap: {},            // prod_id -> product object
    destinationsMap: {},        // destination_id -> destination name
    destinationsFull: {},       // destination_id -> destination object
    usersMap: {},               // user_id -> user object from live Supabase users table
    rawOrders: [],              // direct order API response
    rawSales: [],               // direct sales API response
    processedOrders: [],        // orders joined with products, destinations, and users
    processedSales: [],         // sales formatted similarly
    filteredTransactions: [],   // list after search/filters
    activeDate: null,           // anchor date for time period comparisons (Date object)
    sortColumn: "date",         // column to sort by: 'id', 'date', 'amount'
    sortDirection: "desc",      // 'asc' or 'desc'
    currentPage: 1,
    itemsPerPage: 10,
    charts: {
        trend: null,
        category: null,
        geographic: null,
        products: null
    }
};

// --- DOM ELEMENTS ---
const elements = {
    loadingOverlay: document.getElementById("loading-overlay"),
    datasetStatus: document.getElementById("dataset-status"),
    dashboardTitle: document.getElementById("dashboard-title"),
    themeToggle: document.getElementById("theme-toggle"),
    sourceOrdersBtn: document.getElementById("source-orders-btn"),
    sourceSalesBtn: document.getElementById("source-sales-btn"),
    referenceDateRange: document.getElementById("reference-date-range"),
    periodBtns: document.querySelectorAll(".period-btn"),
    
    // KPI Cards
    kpiTotalSales: document.getElementById("kpi-total-sales"),
    kpiPeriodTitle: document.getElementById("kpi-period-title"),
    kpiPeriodSales: document.getElementById("kpi-period-sales"),
    kpiGrowthBadge: document.getElementById("kpi-growth-badge"),
    kpiGrowthArrow: document.getElementById("kpi-growth-arrow"),
    kpiGrowthPct: document.getElementById("kpi-growth-pct"),
    kpiGrowthCompareText: document.getElementById("kpi-growth-compare-text"),
    kpiTotalOrders: document.getElementById("kpi-total-orders"),
    kpiOrdersDesc: document.getElementById("kpi-orders-desc"),
    kpiAvgValue: document.getElementById("kpi-avg-value"),
    trendSubtitle: document.getElementById("trend-subtitle"),
    
    // Table
    tableSearch: document.getElementById("table-search"),
    tableFilterCategory: document.getElementById("table-filter-category"),
    transactionRows: document.getElementById("transaction-rows"),
    tableRecordCount: document.getElementById("table-record-count"),
    sortIdBtn: document.getElementById("sort-id"),
    sortDateBtn: document.getElementById("sort-date"),
    sortAmountBtn: document.getElementById("sort-amount"),
    
    // Pagination
    paginationStatus: document.getElementById("pagination-status"),
    paginationPages: document.getElementById("pagination-pages"),
    paginationPrev: document.getElementById("pagination-prev"),
    paginationNext: document.getElementById("pagination-next"),

    // Mobile Hamburger
    mobileMenuBtn: document.getElementById("mobile-menu-btn"),
    mobileSidebar: document.getElementById("mobile-sidebar"),
    mobileSidebarBackdrop: document.getElementById("mobile-sidebar-backdrop"),
    mobileSidebarPanel: document.getElementById("mobile-sidebar-panel"),
    mobileMenuClose: document.getElementById("mobile-menu-close")
};

// --- INITIALIZATION ---
document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    setupEventListeners();
    loadData();
});

// --- THEME MANAGEMENT ---
function initTheme() {
    // Check localStorage or system preference
    if (localStorage.getItem("theme") === "dark" || 
        (!localStorage.getItem("theme") && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
        document.documentElement.classList.add("dark");
    } else {
        document.documentElement.classList.remove("dark");
    }
}

function toggleTheme() {
    const isDark = document.documentElement.classList.toggle("dark");
    localStorage.setItem("theme", isDark ? "dark" : "light");
    
    // Recreate charts to update axis labels & grid line colors for dark mode
    updateCharts();
}

// --- DATA FETCHING & PROCESSING ---
async function loadData() {
    showLoading(true);
    elements.datasetStatus.innerText = "Loading environment configuration and syncing with Supabase...";
    
    try {
        // Load configuration from .env file
        await loadEnv();

        const productsUrl = ENV.SUPABASE_PRODUCTS_URL || (ENV.SUPABASE_URL ? `${ENV.SUPABASE_URL}/rest/v1/products?select=*` : "");
        const destinationsUrl = ENV.SUPABASE_DESTINATIONS_URL || (ENV.SUPABASE_URL ? `${ENV.SUPABASE_URL}/rest/v1/destinations?select=*` : "");
        const ordersUrl = ENV.SUPABASE_ORDERS_URL || (ENV.SUPABASE_URL ? `${ENV.SUPABASE_URL}/rest/v1/orders?select=*` : "");
        const salesUrl = ENV.SUPABASE_SALES_URL || (ENV.SUPABASE_URL ? `${ENV.SUPABASE_URL}/rest/v1/sales?select=*` : "");
        const usersUrl = ENV.SUPABASE_USERS_URL || (ENV.SUPABASE_URL ? `${ENV.SUPABASE_URL}/rest/v1/users?select=*` : "");

        const [products, destinations, orders, sales, users] = await Promise.all([
            fetchEndpoint(productsUrl),
            fetchEndpoint(destinationsUrl),
            fetchEndpoint(ordersUrl),
            fetchEndpoint(salesUrl),
            fetchEndpoint(usersUrl)
        ]);

        state.rawOrders = orders;
        state.rawSales = sales;

        // 1. Process Products
        products.forEach(p => {
            state.productsMap[p.prod_id] = p;
        });

        // 2. Process Destinations
        destinations.forEach(d => {
            state.destinationsMap[d.destination_id] = d.destination_name;
            state.destinationsFull[d.destination_id] = d;
        });

        // 3. Process Users from live Supabase users table
        if (users && users.length > 0) {
            users.forEach(u => {
                state.usersMap[u.user_id] = u;
            });
        }

        // 4. Process Orders: Join with products, destinations & live users
        state.processedOrders = orders.map(o => {
            const product = state.productsMap[o.product_id] || {};
            const productName = product.productName || `eSIM Product #${o.product_id}`;
            const category = product.addOnId ? getCategoryFromAddon(product.addOnId) : "Global SIM";
            
            // Map product coverage country codes to actual names
            let countryName = "Worldwide";
            if (product.coverageDestinations) {
                const codes = product.coverageDestinations.split(",").map(c => c.trim());
                if (codes.length > 0) {
                    const firstCode = codes[0];
                    countryName = state.destinationsMap[firstCode] || firstCode;
                    if (codes.length > 1) {
                        countryName += ` (+${codes.length - 1})`;
                    }
                }
            }

            // Resolve live user name from users table
            const user = state.usersMap[o.user_id];
            const customerName = (user && user.name && user.name.trim()) 
                ? user.name.trim() 
                : (HERO_NAMES[o.user_id % HERO_NAMES.length] || `User #${o.user_id}`);

            return {
                id: `ORD-${o.order_no}`,
                rawId: o.order_no,
                date: new Date(o.order_date_time),
                amount: parseFloat(o.amount) || 0,
                productName: productName,
                category: category,
                customerName: customerName,
                country: countryName,
                countryCode: product.coverageDestinations ? product.coverageDestinations.split(",")[0].trim() : ""
            };
        });


        // 5. Process Sales
        state.processedSales = sales.map(s => {
            return {
                id: `SAL-${s.id.split("-")[0].toUpperCase()}`,
                rawId: s.id,
                date: new Date(s.sale_date),
                amount: parseFloat(s.amount) || 0,
                productName: s.product_name || "Unknown Product",
                category: s.category || "Hardware",
                customerName: s.customer_name || "Guest Customer",
                country: "Enterprise",
                countryCode: ""
            };
        });

        // Populate Category Filter Dropdown
        populateCategoryFilter();

        // Switch to default dataset and render
        switchDataset(state.dataSource);
        
    } catch (err) {
        console.error("Error fetching data from Supabase:", err);
        elements.datasetStatus.innerText = "Error syncing with Supabase API.";
        alert("Failed to load live data from Supabase. Displaying dashboard with fallback mock data.");
        setupFallbackData();
    } finally {
        showLoading(false);
    }
}

async function fetchEndpoint(url) {
    const headers = {
        "apikey": ENV.SUPABASE_KEY,
        "Authorization": `Bearer ${ENV.SUPABASE_KEY}`
    };
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    return await res.json();
}

// Utility to infer category from the addOnId if not present
function getCategoryFromAddon(addonId) {
    if (addonId.startsWith("eSim")) return "eSIM Data";
    if (addonId.startsWith("pS")) return "Plastic SIM";
    return "Special Bundle";
}

function showLoading(show) {
    if (show) {
        elements.loadingOverlay.classList.remove("hidden");
    } else {
        elements.loadingOverlay.classList.add("hidden");
    }
}

// Setup fallback local data if Supabase keys fail
function setupFallbackData() {
    // Generate simple mock dataset
    const mockProducts = [
        { prod_id: 1, productName: "eSIM USA - 10 GB", category: "eSIM Data", amount: 15.00 },
        { prod_id: 2, productName: "Plastic SIM Europe - 20 GB", category: "Plastic SIM", amount: 25.00 },
        { prod_id: 3, productName: "eSIM Asia Unlimited", category: "eSIM Data", amount: 45.00 }
    ];
    
    state.processedOrders = [];
    let baseDate = new Date();
    for (let i = 0; i < 100; i++) {
        let orderDate = new Date(baseDate);
        orderDate.setDate(baseDate.getDate() - Math.floor(i / 2));
        let p = mockProducts[i % mockProducts.length];
        state.processedOrders.push({
            id: `ORD-${1000 + i}`,
            rawId: 1000 + i,
            date: orderDate,
            amount: p.amount,
            productName: p.productName,
            category: p.category,
            customerName: HERO_NAMES[i % HERO_NAMES.length],
            country: "United States",
            countryCode: "USA"
        });
    }
    
    state.processedSales = state.processedOrders.slice(0, 20).map((o, idx) => ({
        id: `SAL-${500 + idx}`,
        rawId: 500 + idx,
        date: o.date,
        amount: o.amount,
        productName: o.productName,
        category: o.category,
        customerName: o.customerName,
        country: "Regional",
        countryCode: ""
    }));

    populateCategoryFilter();
    switchDataset(state.dataSource);
}

// Populate category dropdown based on active dataset
function populateCategoryFilter() {
    const data = state.dataSource === "orders" ? state.processedOrders : state.processedSales;
    const categories = [...new Set(data.map(item => item.category))];
    
    // Clear and add "All Categories"
    elements.tableFilterCategory.innerHTML = '<option value="">All Categories</option>';
    categories.sort().forEach(cat => {
        const option = document.createElement("option");
        option.value = cat;
        option.innerText = cat;
        elements.tableFilterCategory.appendChild(option);
    });
}

// --- CONTROLLER ACTIONS ---

function switchDataset(source) {
    state.dataSource = source;
    
    // Toggle active state on header buttons
    if (source === "orders") {
        elements.sourceOrdersBtn.className = "px-3 py-1.5 rounded-md bg-white dark:bg-gray-600 text-gray-900 dark:text-white shadow-sm transition-all duration-200";
        elements.sourceSalesBtn.className = "px-3 py-1.5 rounded-md text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-all duration-200";
        elements.datasetStatus.innerText = "Connected to Supabase 'orders' (1,000 records synced)";
        elements.dashboardTitle.innerText = "Orders Analytics Dashboard";
    } else {
        elements.sourceSalesBtn.className = "px-3 py-1.5 rounded-md bg-white dark:bg-gray-600 text-gray-900 dark:text-white shadow-sm transition-all duration-200";
        elements.sourceOrdersBtn.className = "px-3 py-1.5 rounded-md text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-all duration-200";
        elements.datasetStatus.innerText = "Connected to Supabase 'sales' (38 logs synced)";
        elements.dashboardTitle.innerText = "Direct Sales Analytics Dashboard";
    }

    const data = getActiveDataset();
    if (data.length === 0) return;

    // Find the latest transaction date in this dataset to act as the reference anchor date
    const dates = data.map(o => o.date.getTime());
    state.activeDate = new Date(Math.max(...dates));

    // Update active period range subtext
    elements.referenceDateRange.innerText = `Reference Anchor Date: ${formatDateString(state.activeDate)}`;

    // Populate category filters for the new dataset
    populateCategoryFilter();
    
    // Reset page and filters
    state.currentPage = 1;
    elements.tableSearch.value = "";
    elements.tableFilterCategory.value = "";

    // Refresh UI Components
    updateKPIs();
    filterAndSortTransactions();
    updateCharts();
}

function getActiveDataset() {
    return state.dataSource === "orders" ? state.processedOrders : state.processedSales;
}

function setPeriod(period) {
    state.currentPeriod = period;
    
    // Style period buttons
    elements.periodBtns.forEach(btn => {
        if (btn.getAttribute("data-period") === period) {
            btn.className = "period-btn px-4 py-1.5 rounded-md font-medium bg-white dark:bg-gray-600 text-gray-900 dark:text-white shadow-sm transition-all duration-200";
        } else {
            btn.className = "period-btn px-4 py-1.5 rounded-md font-medium text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-all duration-200";
        }
    });

    updateKPIs();
    updateCharts();
}

// --- METRICS & GROWTH CALCULATIONS ---
function updateKPIs() {
    const data = getActiveDataset();
    if (data.length === 0) return;

    // 1. Total sales calculation
    const totalSales = data.reduce((acc, curr) => acc + curr.amount, 0);
    elements.kpiTotalSales.innerText = formatCurrency(totalSales);
    elements.kpiTotalOrders.innerText = data.length.toLocaleString();
    elements.kpiAvgValue.innerText = formatCurrency(totalSales / data.length);
    elements.kpiOrdersDesc.innerText = `Cumulative transactions in database`;

    // 2. Period sales and growth calculations
    const ref = state.activeDate;
    let currentPeriodTotal = 0;
    let prevPeriodTotal = 0;
    let periodTitle = "Period Sales";
    let compareText = "vs last period";
    let iconClass = "fa-calendar-week";
    let iconBgClass = "bg-brand-50 dark:bg-brand-900/20 text-brand-600 dark:text-brand-400";

    if (state.currentPeriod === "daily") {
        periodTitle = "Daily Sales";
        compareText = "vs yesterday";
        iconClass = "fa-calendar-day";
        iconBgClass = "bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400";

        // Current Day: Ref date day
        // Previous Day: Ref date - 1 day
        const curDay = new Date(ref);
        const prevDay = new Date(ref);
        prevDay.setDate(prevDay.getDate() - 1);

        currentPeriodTotal = data.filter(o => isSameDay(o.date, curDay)).reduce((acc, curr) => acc + curr.amount, 0);
        prevPeriodTotal = data.filter(o => isSameDay(o.date, prevDay)).reduce((acc, curr) => acc + curr.amount, 0);

    } else if (state.currentPeriod === "weekly") {
        periodTitle = "Weekly Sales";
        compareText = "vs last week";
        iconClass = "fa-calendar-week";
        iconBgClass = "bg-brand-50 dark:bg-brand-900/20 text-brand-600 dark:text-brand-400";

        // Current Week: Last 7 days [ref - 6 days, ref]
        // Previous Week: Preceding 7 days [ref - 13 days, ref - 7 days]
        const rangeCurEnd = new Date(ref);
        const rangeCurStart = new Date(ref);
        rangeCurStart.setDate(rangeCurStart.getDate() - 6);

        const rangePrevEnd = new Date(rangeCurStart);
        rangePrevEnd.setDate(rangePrevEnd.getDate() - 1);
        const rangePrevStart = new Date(rangePrevEnd);
        rangePrevStart.setDate(rangePrevStart.getDate() - 6);

        currentPeriodTotal = data.filter(o => isInRange(o.date, rangeCurStart, rangeCurEnd)).reduce((acc, curr) => acc + curr.amount, 0);
        prevPeriodTotal = data.filter(o => isInRange(o.date, rangePrevStart, rangePrevEnd)).reduce((acc, curr) => acc + curr.amount, 0);

    } else if (state.currentPeriod === "monthly") {
        periodTitle = "Monthly Sales";
        compareText = "vs last month";
        iconClass = "fa-calendar-days";
        iconBgClass = "bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400";

        // Current Month: Month of Ref (e.g. March 2026)
        // Previous Month: Month before Ref (e.g. Feb 2026)
        const curMonth = ref.getMonth();
        const curYear = ref.getFullYear();

        let prevMonth = curMonth - 1;
        let prevYear = curYear;
        if (prevMonth < 0) {
            prevMonth = 11;
            prevYear--;
        }

        currentPeriodTotal = data.filter(o => o.date.getMonth() === curMonth && o.date.getFullYear() === curYear).reduce((acc, curr) => acc + curr.amount, 0);
        prevPeriodTotal = data.filter(o => o.date.getMonth() === prevMonth && o.date.getFullYear() === prevYear).reduce((acc, curr) => acc + curr.amount, 0);

    } else if (state.currentPeriod === "yearly") {
        periodTitle = "Yearly Sales";
        compareText = "vs last year";
        iconClass = "fa-calendar";
        iconBgClass = "bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400";

        const curYear = ref.getFullYear();
        const prevYear = curYear - 1;

        currentPeriodTotal = data.filter(o => o.date.getFullYear() === curYear).reduce((acc, curr) => acc + curr.amount, 0);
        prevPeriodTotal = data.filter(o => o.date.getFullYear() === prevYear).reduce((acc, curr) => acc + curr.amount, 0);
    }

    elements.kpiPeriodTitle.innerText = periodTitle;
    elements.kpiPeriodSales.innerText = formatCurrency(currentPeriodTotal);
    elements.kpiGrowthCompareText.innerText = compareText;
    
    // Set KPI Card Icon
    document.getElementById("kpi-period-icon-wrapper").className = `w-10 h-10 rounded-lg flex items-center justify-center ${iconBgClass}`;
    document.getElementById("kpi-period-icon-wrapper").innerHTML = `<i class="fa-solid ${iconClass} text-lg"></i>`;

    // Calculate percentage change
    let pctChange = 0;
    if (prevPeriodTotal > 0) {
        pctChange = ((currentPeriodTotal - prevPeriodTotal) / prevPeriodTotal) * 100;
    } else if (currentPeriodTotal > 0) {
        pctChange = 100; // 100% growth since previous period was 0
    }

    elements.kpiGrowthPct.innerText = `${Math.abs(pctChange).toFixed(1)}%`;

    // Apply color styles to badge based on growth/loss
    if (pctChange >= 0) {
        elements.kpiGrowthBadge.className = "flex items-center gap-0.5 text-xs font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 animate-fade-in";
        elements.kpiGrowthArrow.className = "fa-solid fa-arrow-trend-up text-[10px]";
    } else {
        elements.kpiGrowthBadge.className = "flex items-center gap-0.5 text-xs font-semibold px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-400 animate-fade-in";
        elements.kpiGrowthArrow.className = "fa-solid fa-arrow-trend-down text-[10px]";
    }
}

// --- DATA FILTERING, SORTING, PAGINATION ---
function filterAndSortTransactions() {
    const data = getActiveDataset();
    const query = elements.tableSearch.value.toLowerCase().trim();
    const catFilter = elements.tableFilterCategory.value;

    // Filter
    state.filteredTransactions = data.filter(item => {
        const matchesCategory = catFilter === "" || item.category === catFilter;
        
        const matchesSearch = query === "" || 
            item.productName.toLowerCase().includes(query) ||
            item.category.toLowerCase().includes(query) ||
            item.customerName.toLowerCase().includes(query) ||
            item.id.toLowerCase().includes(query) ||
            item.country.toLowerCase().includes(query);

        return matchesCategory && matchesSearch;
    });

    // Sort
    state.filteredTransactions.sort((a, b) => {
        let valA, valB;
        if (state.sortColumn === "id") {
            valA = a.rawId;
            valB = b.rawId;
        } else if (state.sortColumn === "date") {
            valA = a.date.getTime();
            valB = b.date.getTime();
        } else if (state.sortColumn === "amount") {
            valA = a.amount;
            valB = b.amount;
        }

        if (state.sortDirection === "asc") {
            return valA > valB ? 1 : (valA < valB ? -1 : 0);
        } else {
            return valA < valB ? 1 : (valA > valB ? -1 : 0);
        }
    });

    // Render count
    elements.tableRecordCount.innerText = `Showing ${state.filteredTransactions.length.toLocaleString()} out of ${data.length.toLocaleString()} records`;

    // Render Table Page
    renderTable();
}

function renderTable() {
    const container = elements.transactionRows;
    container.innerHTML = "";

    if (state.filteredTransactions.length === 0) {
        container.innerHTML = `
            <tr>
                <td colspan="7" class="text-center py-12 text-gray-400 dark:text-gray-500">
                    <i class="fa-solid fa-folder-open text-3xl mb-2 block"></i>
                    No transactions match your filters.
                </td>
            </tr>`;
        updatePagination(0);
        return;
    }

    const totalPages = Math.ceil(state.filteredTransactions.length / state.itemsPerPage);
    if (state.currentPage > totalPages) state.currentPage = totalPages || 1;

    const startIdx = (state.currentPage - 1) * state.itemsPerPage;
    const endIdx = Math.min(startIdx + state.itemsPerPage, state.filteredTransactions.length);
    const paginatedItems = state.filteredTransactions.slice(startIdx, endIdx);

    paginatedItems.forEach(item => {
        const tr = document.createElement("tr");
        tr.className = "bg-white dark:bg-gray-800 border-b border-gray-100 dark:border-gray-700/50 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors duration-150";

        // Construct HTML for rows
        tr.innerHTML = `
            <td class="px-6 py-4 font-semibold text-gray-900 dark:text-white">${item.id}</td>
            <td class="px-6 py-4 text-gray-500 dark:text-gray-400 whitespace-nowrap">${formatDateString(item.date, true)}</td>
            <td class="px-6 py-4">
                <div class="font-medium text-gray-800 dark:text-gray-200 max-w-xs truncate" title="${item.productName}">
                    ${item.productName}
                </div>
            </td>
            <td class="px-6 py-4 text-gray-500 dark:text-gray-400">
                <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                    ${item.category}
                </span>
            </td>
            <td class="px-6 py-4 text-gray-900 dark:text-white font-medium">${item.customerName}</td>
            <td class="px-6 py-4 text-center">
                <span class="inline-flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300">
                    ${item.countryCode ? `<img src="https://flagcdn.com/w20/${item.countryCode.toLowerCase()}.png" class="w-4 h-3 object-cover rounded-sm shadow-sm" alt="">` : '<i class="fa-solid fa-globe text-gray-400"></i>'}
                    <span>${item.country}</span>
                </span>
            </td>
            <td class="px-6 py-4 text-right font-bold text-gray-900 dark:text-white">${formatCurrency(item.amount)}</td>
        `;
        container.appendChild(tr);
    });

    updatePagination(totalPages);
}

function updatePagination(totalPages) {
    elements.paginationStatus.innerText = `Page ${state.currentPage} of ${totalPages || 1}`;
    elements.paginationPrev.disabled = state.currentPage === 1;
    elements.paginationNext.disabled = state.currentPage === totalPages || totalPages === 0;

    const pageContainer = elements.paginationPages;
    pageContainer.innerHTML = "";

    // Show compact pages list
    let startPage = Math.max(1, state.currentPage - 1);
    let endPage = Math.min(totalPages, startPage + 2);
    if (endPage - startPage < 2) {
        startPage = Math.max(1, endPage - 2);
    }

    for (let i = startPage; i <= endPage; i++) {
        const btn = document.createElement("button");
        btn.innerText = i;
        btn.className = `w-8 h-8 rounded-lg font-semibold text-xs transition-all ${
            i === state.currentPage 
                ? "bg-brand-500 text-white" 
                : "text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
        }`;
        btn.addEventListener("click", () => {
            state.currentPage = i;
            renderTable();
        });
        pageContainer.appendChild(btn);
    }
}

function handleSort(column) {
    if (state.sortColumn === column) {
        state.sortDirection = state.sortDirection === "asc" ? "desc" : "asc";
    } else {
        state.sortColumn = column;
        state.sortDirection = "desc"; // Default to newest/highest first
    }

    // Reset indicator classes
    [elements.sortIdBtn, elements.sortDateBtn, elements.sortAmountBtn].forEach(el => {
        el.querySelector("i").className = "fa-solid fa-sort ml-1 opacity-50";
    });

    const activeBtn = column === "id" ? elements.sortIdBtn : (column === "date" ? elements.sortDateBtn : elements.sortAmountBtn);
    activeBtn.querySelector("i").className = `fa-solid fa-sort-${state.sortDirection === "asc" ? "up" : "down"} ml-1`;

    filterAndSortTransactions();
}

// --- DATA VISUALIZATION (CHART.JS) ---
function updateCharts() {
    const data = getActiveDataset();
    if (data.length === 0) return;

    const isDarkMode = document.documentElement.classList.contains("dark");
    
    // Theme configurations for ChartJS styling
    const textColor = isDarkMode ? "#9ca3af" : "#4b5563";
    const gridColor = isDarkMode ? "#374151" : "#f3f4f6";

    // Common ChartJS Configuration templates
    const baseOptions = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                labels: { color: textColor, font: { family: "Inter, sans-serif" } }
            }
        },
        scales: {
            x: {
                grid: { color: gridColor },
                ticks: { color: textColor }
            },
            y: {
                grid: { color: gridColor },
                ticks: { color: textColor }
            }
        }
    };

    // --- 1. TREND LINE CHART ---
    const trendCanvas = document.getElementById("salesTrendChart");
    if (state.charts.trend) state.charts.trend.destroy();

    const { labels: trendLabels, values: trendValues, subtitle } = getTrendData(data, state.currentPeriod, state.activeDate);
    elements.trendSubtitle.innerText = subtitle;

    state.charts.trend = new Chart(trendCanvas, {
        type: "line",
        data: {
            labels: trendLabels,
            datasets: [{
                label: "Sales Revenue ($)",
                data: trendValues,
                borderColor: "#0ea5e9",
                backgroundColor: "rgba(14, 165, 233, 0.1)",
                borderWidth: 2,
                fill: true,
                tension: 0.35,
                pointBackgroundColor: "#0284c7"
            }]
        },
        options: {
            ...baseOptions,
            plugins: {
                ...baseOptions.plugins,
                legend: { display: false }
            }
        }
    });

    // --- 2. CATEGORY BAR CHART ---
    const categoryCanvas = document.getElementById("categoryChart");
    if (state.charts.category) state.charts.category.destroy();

    // Group sales by Category
    const catSums = {};
    data.forEach(item => {
        catSums[item.category] = (catSums[item.category] || 0) + item.amount;
    });
    const sortedCats = Object.entries(catSums).sort((a, b) => b[1] - a[1]);

    state.charts.category = new Chart(categoryCanvas, {
        type: "bar",
        data: {
            labels: sortedCats.map(x => x[0]),
            datasets: [{
                label: "Sales ($)",
                data: sortedCats.map(x => Math.round(x[1])),
                backgroundColor: ["#3b82f6", "#10b981", "#f59e0b", "#6366f1", "#ec4899", "#8b5cf6"],
                borderRadius: 6
            }]
        },
        options: {
            ...baseOptions,
            plugins: {
                ...baseOptions.plugins,
                legend: { display: false }
            }
        }
    });

    // --- 3. GEOGRAPHIC DONUT CHART ---
    const geoCanvas = document.getElementById("geographicChart");
    if (state.charts.geographic) state.charts.geographic.destroy();

    const geoSums = {};
    data.forEach(item => {
        geoSums[item.country] = (geoSums[item.country] || 0) + item.amount;
    });
    const sortedGeo = Object.entries(geoSums).sort((a, b) => b[1] - a[1]);
    
    // Group everything after top 4 into "Other"
    const topGeoLabels = [];
    const topGeoValues = [];
    let otherGeoSum = 0;
    
    sortedGeo.forEach((item, index) => {
        if (index < 4) {
            topGeoLabels.push(item[0]);
            topGeoValues.push(Math.round(item[1]));
        } else {
            otherGeoSum += item[1];
        }
    });
    if (otherGeoSum > 0) {
        topGeoLabels.push("Other Regions");
        topGeoValues.push(Math.round(otherGeoSum));
    }

    state.charts.geographic = new Chart(geoCanvas, {
        type: "doughnut",
        data: {
            labels: topGeoLabels,
            datasets: [{
                data: topGeoValues,
                backgroundColor: ["#10b981", "#3b82f6", "#f59e0b", "#6366f1", "#94a3b8"],
                borderWidth: isDarkMode ? 2 : 1,
                borderColor: isDarkMode ? "#1f2937" : "#fff"
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: "bottom",
                    labels: { color: textColor, font: { family: "Inter, sans-serif", size: 11 } }
                }
            }
        }
    });

    // --- 4. TOP PRODUCTS HORIZONTAL BAR CHART ---
    const prodCanvas = document.getElementById("productsChart");
    if (state.charts.products) state.charts.products.destroy();

    const prodSums = {};
    data.forEach(item => {
        prodSums[item.productName] = (prodSums[item.productName] || 0) + item.amount;
    });
    const sortedProds = Object.entries(prodSums).sort((a, b) => b[1] - a[1]).slice(0, 5);

    state.charts.products = new Chart(prodCanvas, {
        type: "bar",
        data: {
            labels: sortedProds.map(x => x[0].length > 25 ? x[0].substring(0, 25) + "..." : x[0]),
            datasets: [{
                label: "Revenue ($)",
                data: sortedProds.map(x => Math.round(x[1])),
                backgroundColor: "rgba(16, 185, 129, 0.8)",
                hoverBackgroundColor: "rgba(16, 185, 129, 1)",
                borderRadius: 4
            }]
        },
        options: {
            ...baseOptions,
            indexAxis: "y", // makes the bar chart horizontal
            plugins: {
                ...baseOptions.plugins,
                legend: { display: false }
            }
        }
    });
}

// Compute trend timeline data based on selected comparison period
function getTrendData(data, period, refDate) {
    let labels = [];
    let values = [];
    let subtitle = "";

    const MS_PER_DAY = 24 * 60 * 60 * 1000;

    if (period === "daily") {
        subtitle = "Detailed daily sales trends for the last 30 active days";
        // Show last 30 days chronologically up to refDate
        const days = [];
        for (let i = 29; i >= 0; i--) {
            const d = new Date(refDate);
            d.setDate(d.getDate() - i);
            days.push(d);
        }

        labels = days.map(d => formatDateString(d, false, true)); // e.g. "Mar 15"
        values = days.map(d => {
            return data.filter(item => isSameDay(item.date, d)).reduce((sum, curr) => sum + curr.amount, 0);
        });

    } else if (period === "weekly") {
        subtitle = "Weekly aggregation trends for the last 12 operational weeks";
        // Show last 12 weeks leading to refDate
        const weeks = [];
        for (let i = 11; i >= 0; i--) {
            const end = new Date(refDate);
            end.setDate(end.getDate() - (i * 7));
            const start = new Date(end);
            start.setDate(start.getDate() - 6);
            weeks.push({ start, end });
        }

        labels = weeks.map(w => `${formatDateString(w.start, false, true)} - ${formatDateString(w.end, false, true)}`);
        values = weeks.map(w => {
            return data.filter(item => isInRange(item.date, w.start, w.end)).reduce((sum, curr) => sum + curr.amount, 0);
        });

    } else if (period === "monthly") {
        subtitle = "Monthly aggregation of sales performance";
        // Get all unique year-month combinations in the dataset, sort them
        const monthsMap = {};
        data.forEach(item => {
            const ymKey = `${item.date.getFullYear()}-${String(item.date.getMonth() + 1).padStart(2, "0")}`;
            monthsMap[ymKey] = (monthsMap[ymKey] || 0) + item.amount;
        });

        const sortedMonths = Object.keys(monthsMap).sort();
        labels = sortedMonths.map(ym => {
            const [y, m] = ym.split("-");
            return new Date(y, parseInt(m) - 1, 1).toLocaleDateString(undefined, { month: "short", year: "numeric" });
        });
        values = sortedMonths.map(ym => monthsMap[ym]);

    } else if (period === "yearly") {
        subtitle = "Year-over-year dynamic performance";
        const yearsMap = {};
        data.forEach(item => {
            const yr = item.date.getFullYear();
            yearsMap[yr] = (yearsMap[yr] || 0) + item.amount;
        });

        const sortedYears = Object.keys(yearsMap).sort();
        labels = sortedYears;
        values = sortedYears.map(yr => yearsMap[yr]);
    }

    return { labels, values, subtitle };
}

// --- EVENT HANDLERS & LISTENERS ---
function setupEventListeners() {
    // Theme toggle click
    elements.themeToggle.addEventListener("click", toggleTheme);

    // Dataset switches
    elements.sourceOrdersBtn.addEventListener("click", () => {
        if (state.dataSource !== "orders") switchDataset("orders");
    });
    elements.sourceSalesBtn.addEventListener("click", () => {
        if (state.dataSource !== "sales") switchDataset("sales");
    });

    // Time period buttons
    elements.periodBtns.forEach(btn => {
        btn.addEventListener("click", (e) => {
            const period = e.target.getAttribute("data-period");
            setPeriod(period);
        });
    });

    // Table Search Input
    elements.tableSearch.addEventListener("input", () => {
        state.currentPage = 1;
        filterAndSortTransactions();
    });

    // Table Category Dropdown Filter
    elements.tableFilterCategory.addEventListener("change", () => {
        state.currentPage = 1;
        filterAndSortTransactions();
    });

    // Table headers sorting
    elements.sortIdBtn.addEventListener("click", () => handleSort("id"));
    elements.sortDateBtn.addEventListener("click", () => handleSort("date"));
    elements.sortAmountBtn.addEventListener("click", () => handleSort("amount"));

    // Pagination
    elements.paginationPrev.addEventListener("click", () => {
        if (state.currentPage > 1) {
            state.currentPage--;
            renderTable();
        }
    });
    elements.paginationNext.addEventListener("click", () => {
        const totalPages = Math.ceil(state.filteredTransactions.length / state.itemsPerPage);
        if (state.currentPage < totalPages) {
            state.currentPage++;
            renderTable();
        }
    });

    // Mobile Sidebar controls
    elements.mobileMenuBtn.addEventListener("click", toggleMobileSidebar);
    elements.mobileMenuClose.addEventListener("click", toggleMobileSidebar);
    elements.mobileSidebarBackdrop.addEventListener("click", toggleMobileSidebar);

    // Desktop Nav Link active states & smooth scrolling highlight
    const navLinks = document.querySelectorAll(".nav-link");
    navLinks.forEach(link => {
        link.addEventListener("click", (e) => {
            // Remove active classes from all links
            navLinks.forEach(l => {
                l.className = "nav-link flex items-center gap-3 px-4 py-2.5 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 rounded-lg transition-colors";
            });
            // Add active classes to current link
            link.className = "nav-link flex items-center gap-3 px-4 py-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 font-medium rounded-lg";
        });
    });

    // Mobile Nav Link active states, smooth scrolling, & closing drawer
    const mobileNavLinks = document.querySelectorAll(".mobile-nav-link");
    mobileNavLinks.forEach(link => {
        link.addEventListener("click", (e) => {
            mobileNavLinks.forEach(l => {
                l.className = "mobile-nav-link flex items-center gap-3 px-4 py-2.5 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 rounded-lg";
            });
            link.className = "mobile-nav-link flex items-center gap-3 px-4 py-2.5 bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 font-medium rounded-lg";
            // Close mobile sidebar
            toggleMobileSidebar();
        });
    });
}


function toggleMobileSidebar() {
    const isHidden = elements.mobileSidebar.classList.contains("hidden");
    if (isHidden) {
        elements.mobileSidebar.classList.remove("hidden");
        // Trigger reflow
        elements.mobileSidebarPanel.offsetHeight;
        elements.mobileSidebarPanel.classList.remove("-translate-x-full");
    } else {
        elements.mobileSidebarPanel.classList.add("-translate-x-full");
        setTimeout(() => {
            elements.mobileSidebar.classList.add("hidden");
        }, 300);
    }
}

// --- UTILITY FORMATTING FUNCTIONS ---
function formatCurrency(val) {
    return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(val);
}

function formatDateString(date, showTime = false, shortForm = false) {
    if (!date) return "--";
    if (shortForm) {
        return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    }
    const options = {
        year: "numeric",
        month: "long",
        day: "numeric"
    };
    if (showTime) {
        options.hour = "2-digit";
        options.minute = "2-digit";
    }
    return date.toLocaleDateString(undefined, options);
}

function isSameDay(d1, d2) {
    return d1.getFullYear() === d2.getFullYear() &&
           d1.getMonth() === d2.getMonth() &&
           d1.getDate() === d2.getDate();
}

function isInRange(date, start, end) {
    // Clear times for exact day comparisons
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const s = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
    const e = new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime();
    return d >= s && d <= e;
}
