// Valores de respaldo para cuando la consulta al BCV o Supabase no esté disponible.
const DEFAULT_EXCHANGE_RATE = 939.92;
const EXCHANGE_RATE_STORAGE_KEY = "outfitsVeBcvRate";
const EXCHANGE_RATE_URL = "https://ve.dolarapi.com/v1/dolares/oficial";
const products = [];
let exchangeRate = readSavedExchangeRate() ?? DEFAULT_EXCHANGE_RATE;
let productLoadError = null;
const cart = new Map();
let activeCategory = "Todos";

const productGrid = document.getElementById("product-grid");
const productTemplate = document.getElementById("product-template");
const searchInput = document.getElementById("search-input");
const resultsLabel = document.getElementById("results-label");
const emptyState = document.getElementById("empty-state");
const emptyTitle = document.getElementById("empty-title");
const emptyDescription = document.getElementById("empty-description");
const cartDrawer = document.getElementById("cart-drawer");
const cartOverlay = document.getElementById("cart-overlay");
const cartItems = document.getElementById("cart-items");
const cartCount = document.getElementById("cart-count");
const cartSubtitle = document.getElementById("cart-subtitle");
const cartTotalUsd = document.getElementById("cart-total-usd");
const cartTotalBs = document.getElementById("cart-total-bs");
const whatsappButton = document.getElementById("whatsapp-order");
const exchangeRateLabel = document.getElementById("exchange-rate");
const exchangeRateStatus = document.getElementById("rate-status");

function readSavedExchangeRate() {
    try {
        const savedRate = Number(localStorage.getItem(EXCHANGE_RATE_STORAGE_KEY));
        return Number.isFinite(savedRate) && savedRate > 0 ? savedRate : null;
    } catch (error) {
        console.warn("No se pudo leer la tasa BCV guardada en este navegador.", error);
        return null;
    }
}

function getDatabase() {
    if (typeof db === "undefined" || !db) {
        throw new Error("No se pudo inicializar Supabase. Revisa la carga de supabase-config.js.");
    }
    return db;
}

function normalizeSizes(value) {
    if (Array.isArray(value)) return value.map((size) => String(size).trim()).filter(Boolean);
    if (typeof value === "string") return value.split(/[,\n;]+/).map((size) => size.trim()).filter(Boolean);
    return [];
}

function mapProduct(row) {
    const minOrder = Number(row.pedido_minimo);
    const normalizedMinOrder = Number.isFinite(minOrder) && minOrder > 0 ? Math.floor(minOrder) : 1;
    const category = String(row.categoria || "");
    return {
        id: row.id,
        name: String(row.nombre || ""),
        category,
        description: String(row.descripcion || ""),
        price: Number(row.precio_usd),
        image: String(row.imagen_url || "images/background.jpg"),
        sizes: normalizeSizes(row.tallas),
        stock: Math.max(0, Number(row.stock) || 0),
        minOrder: normalizedMinOrder,
        wholesale: category === "Al Mayor" || normalizedMinOrder > 1
    };
}

async function loadProducts() {
    productLoadError = null;
    resultsLabel.textContent = "Cargando productos...";
    try {
        const { data, error } = await getDatabase()
            .from("productos")
            .select("id,nombre,categoria,descripcion,tallas,precio_usd,imagen_url,stock,pedido_minimo")
            .order("id", { ascending: true });
        if (error) throw error;

        products.splice(0, products.length, ...(data || []).map(mapProduct));
    } catch (error) {
        productLoadError = error;
        products.splice(0);
        console.error("No se pudieron cargar los productos desde Supabase.", error);
    }
    renderProducts();
}

function refreshExchangeRateDisplay() {
    exchangeRateLabel.textContent = exchangeRate.toFixed(2);
}

// Consulta la tasa oficial y conserva una tasa válida cuando no hay conexión.
async function updateExchangeRate() {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);
    try {
        const response = await fetch(EXCHANGE_RATE_URL, { cache: "no-store", signal: controller.signal });
        if (!response.ok) {
            throw new Error(`La consulta BCV respondió con HTTP ${response.status}.`);
        }

        const data = await response.json();
        const averageRate = Number(data.promedio);
        if (!Number.isFinite(averageRate) || averageRate <= 0) {
            throw new Error("La respuesta BCV no contiene un promedio válido.");
        }
        const liveRate = Number(averageRate.toFixed(2));

        exchangeRate = liveRate;
        refreshExchangeRateDisplay();
        try {
            localStorage.setItem(EXCHANGE_RATE_STORAGE_KEY, String(liveRate));
            exchangeRateStatus.textContent = "Tasa BCV actualizada";
        } catch (error) {
            console.warn("La tasa BCV se actualizó, pero no se pudo guardar en este navegador.", error);
            exchangeRateStatus.textContent = "Tasa BCV actualizada · no guardada";
        }
    } catch (error) {
        console.warn("No se pudo consultar la tasa BCV; se usará la última tasa disponible.", error);
        let configuredRate = null;
        try {
            const { data, error: configError } = await getDatabase()
                .from("configuracion")
                .select("tasa_bcv")
                .eq("id", 1)
                .maybeSingle();
            if (configError) throw configError;
            const parsedRate = Number(data && data.tasa_bcv);
            if (Number.isFinite(parsedRate) && parsedRate > 0) configuredRate = parsedRate;
        } catch (configError) {
            console.error("No se pudo leer la tasa de respaldo desde Supabase.", configError);
        }

        const savedRate = readSavedExchangeRate();
        exchangeRate = configuredRate ?? savedRate ?? DEFAULT_EXCHANGE_RATE;
        refreshExchangeRateDisplay();
        exchangeRateStatus.textContent = configuredRate !== null
            ? "BCV no disponible · tasa guardada en Supabase"
            : savedRate !== null
                ? "Sin conexión · usando tasa guardada"
                : "Sin conexión · usando tasa inicial";
    } finally {
        window.clearTimeout(timeoutId);
    }

    renderProducts();
    renderCart();
}

function formatUsd(amount) {
    return `$${amount.toFixed(2)}`;
}

function formatBolivars(amount) {
    return `Bs. ${amount.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Filtra por categoría y por texto mientras el usuario escribe.
function renderProducts() {
    const searchTerm = searchInput.value.trim().toLocaleLowerCase("es");
    const visibleProducts = products.filter((product) => {
        const matchesCategory = activeCategory === "Todos"
            || (activeCategory === "Al Mayor" ? product.wholesale : product.category === activeCategory);
        const matchesSearch = `${product.name} ${product.category} ${product.description}`.toLocaleLowerCase("es").includes(searchTerm);
        return matchesCategory && matchesSearch;
    });

    productGrid.replaceChildren();
    visibleProducts.forEach((product) => {
        const card = productTemplate.content.firstElementChild.cloneNode(true);
        const image = card.querySelector(".product-image");
        image.src = product.image;
        image.alt = product.name;
        image.addEventListener("error", () => {
            image.src = "images/background.jpg";
        }, { once: true });

        card.querySelector(".product-badge").textContent = product.wholesale
            ? `Pedido mín. ${product.minOrder}`
            : `${product.stock} disponibles`;
        card.querySelector(".product-category").textContent = product.category;
        card.querySelector(".product-name").textContent = product.name;
        const description = card.querySelector(".product-description");
        description.textContent = product.description;
        description.hidden = !product.description;
        card.querySelector(".product-sizes").textContent = `Tallas: ${product.sizes.join(", ") || "No especificadas"}`;
        card.querySelector(".product-price").textContent = formatUsd(product.price);
        card.querySelector(".product-bs").textContent = formatBolivars(product.price * exchangeRate);
        card.querySelector(".add-button").addEventListener("click", () => addToCart(product));
        productGrid.appendChild(card);
    });

    if (productLoadError) {
        resultsLabel.textContent = "No se pudo conectar con el catálogo";
        emptyTitle.textContent = "No se pudieron cargar los productos";
        emptyDescription.textContent =
            `Revisa la conexión y los permisos de lectura de productos. Error: ${productLoadError.message}`;
    } else {
        resultsLabel.textContent = `${visibleProducts.length} ${visibleProducts.length === 1 ? "producto" : "productos"} disponibles`;
        emptyTitle.textContent = "No encontramos productos";
        emptyDescription.textContent = "Prueba con otra búsqueda o categoría.";
    }
    emptyState.hidden = visibleProducts.length > 0;
}

// Agrega productos y respeta el mínimo de compra indicado en las tarjetas.
function addToCart(product) {
    const currentQuantity = cart.get(product.id) || 0;
    const increment = currentQuantity === 0 && product.minOrder ? product.minOrder : 1;
    if (currentQuantity + increment > product.stock) {
        showToast("No hay suficiente stock para agregar más unidades.");
        return;
    }
    cart.set(product.id, currentQuantity + increment);
    renderCart();
    showToast(product.minOrder > 1 && currentQuantity === 0
        ? `Se agregaron ${increment} unidades (pedido mínimo).`
        : "Producto agregado al carrito.");
}

function updateQuantity(product, change) {
    const quantity = cart.get(product.id);
    const nextQuantity = quantity + change;
    const minimum = product.minOrder || 1;

    if (nextQuantity < minimum) {
        showToast(`La compra mínima de este producto es ${minimum} unidades.`);
        return;
    }
    if (nextQuantity > product.stock) {
        showToast("No hay más unidades disponibles.");
        return;
    }
    cart.set(product.id, nextQuantity);
    renderCart();
}

function renderCart() {
    cartItems.replaceChildren();
    let totalItems = 0;
    let totalUsd = 0;

    cart.forEach((quantity, productId) => {
        const product = products.find((item) => item.id === productId);
        if (!product) return;

        totalItems += quantity;
        totalUsd += product.price * quantity;
        const row = document.getElementById("cart-item-template").content.firstElementChild.cloneNode(true);
        const image = row.querySelector(".cart-image");
        image.src = product.image;
        image.alt = product.name;
        image.addEventListener("error", () => {
            image.src = "images/background.jpg";
        }, { once: true });
        row.querySelector(".cart-name").textContent = product.name;
        row.querySelector(".cart-unit-price").textContent = `${formatUsd(product.price)} c/u`;
        row.querySelector(".cart-quantity").textContent = quantity;
        row.querySelector(".quantity-minus").addEventListener("click", () => updateQuantity(product, -1));
        row.querySelector(".quantity-plus").addEventListener("click", () => updateQuantity(product, 1));
        row.querySelector(".remove-item").addEventListener("click", () => {
            cart.delete(product.id);
            renderCart();
        });
        cartItems.appendChild(row);
    });

    cartCount.textContent = totalItems;
    cartSubtitle.textContent = `${totalItems} ${totalItems === 1 ? "producto" : "productos"}`;
    cartTotalUsd.textContent = formatUsd(totalUsd);
    cartTotalBs.textContent = formatBolivars(totalUsd * exchangeRate);
    whatsappButton.disabled = cart.size === 0;

    if (cart.size === 0) {
        const emptyMessage = document.createElement("p");
        emptyMessage.className = "py-12 text-center text-sm text-slate-500";
        emptyMessage.textContent = "Tu carrito está vacío. Agrega productos para comenzar.";
        cartItems.appendChild(emptyMessage);
    }
}

// Abre y cierra el panel lateral del carrito.
function openCart() {
    cartOverlay.hidden = false;
    requestAnimationFrame(() => {
        cartOverlay.classList.remove("opacity-0");
        cartOverlay.classList.add("opacity-100");
        cartDrawer.classList.remove("drawer-closed");
    });
    cartDrawer.setAttribute("aria-hidden", "false");
    document.body.classList.add("overflow-hidden");
}

function closeCart() {
    cartOverlay.classList.remove("opacity-100");
    cartOverlay.classList.add("opacity-0");
    cartDrawer.classList.add("drawer-closed");
    cartDrawer.setAttribute("aria-hidden", "true");
    document.body.classList.remove("overflow-hidden");
    window.setTimeout(() => {
        if (cartDrawer.classList.contains("drawer-closed")) cartOverlay.hidden = true;
    }, 240);
}

// Guarda el pedido antes de abrir WhatsApp para evitar órdenes no registradas.
async function sendWhatsAppOrder() {
    if (cart.size === 0) return;
    const whatsappWindow = window.open("about:blank", "_blank");
    if (!whatsappWindow) {
        showToast("Permite las ventanas emergentes para continuar con WhatsApp.");
        return;
    }

    whatsappButton.disabled = true;
    const orderLines = [];
    const orderDetails = [];
    let totalUsd = 0;

    cart.forEach((quantity, productId) => {
        const product = products.find((item) => item.id === productId);
        if (!product) return;
        const lineTotal = product.price * quantity;
        totalUsd += lineTotal;
        orderLines.push(`- ${product.name} x${quantity}: ${formatUsd(lineTotal)}`);
        orderDetails.push({
            producto_id: product.id,
            nombre: product.name,
            cantidad: quantity,
            precio_unitario_usd: product.price,
            subtotal_usd: lineTotal
        });
    });

    const totalBs = Number((totalUsd * exchangeRate).toFixed(2));
    const message = [
        "¡Hola! Quiero confirmar este pedido de Outfits VE:",
        "",
        ...orderLines,
        "",
        `Total: ${formatUsd(totalUsd)} (${formatBolivars(totalBs)})`,
        `Tasa del día: Bs. ${exchangeRate.toFixed(2)}`,
        "",
        "Quisiera confirmar el pago por Pago Móvil o Zelle. ¿Me indican los datos para completar la compra?"
    ].join("\n");

    try {
        const { error } = await getDatabase().from("pedidos").insert({
            total_usd: Number(totalUsd.toFixed(2)),
            total_bs: totalBs,
            detalle: JSON.stringify(orderDetails),
            estado: "Pendiente"
        });
        if (error) throw error;

        whatsappWindow.opener = null;
        whatsappWindow.location.replace(`https://wa.me/?text=${encodeURIComponent(message)}`);
    } catch (error) {
        whatsappWindow.close();
        console.error("No se pudo guardar el pedido en Supabase.", error);
        showToast(`No se guardó el pedido. Revisa permisos de pedidos: ${error.message}`);
    } finally {
        whatsappButton.disabled = cart.size === 0;
    }
}

// Notificaciones breves para confirmar acciones y límites de stock.
let toastTimeout;
function showToast(message) {
    let toast = document.getElementById("market-toast");
    if (!toast) {
        toast = document.createElement("div");
        toast.id = "market-toast";
        toast.className = "fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-xl bg-slate-900 px-4 py-3 text-center text-sm font-semibold text-white shadow-xl";
        toast.setAttribute("role", "status");
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => {
        toast.hidden = true;
    }, 2600);
}

searchInput.addEventListener("input", renderProducts);
document.querySelectorAll(".category-button").forEach((button) => {
    button.addEventListener("click", () => {
        activeCategory = button.dataset.category;
        document.querySelectorAll(".category-button").forEach((categoryButton) => {
            categoryButton.classList.remove("bg-emerald-600", "text-white");
            categoryButton.classList.add("text-slate-600");
        });
        button.classList.add("bg-emerald-600", "text-white");
        button.classList.remove("text-slate-600");
        renderProducts();
    });
});

document.getElementById("open-cart").addEventListener("click", openCart);
document.getElementById("close-cart").addEventListener("click", closeCart);
cartOverlay.addEventListener("click", closeCart);
whatsappButton.addEventListener("click", sendWhatsAppOrder);
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && cartDrawer.getAttribute("aria-hidden") === "false") closeCart();
});

refreshExchangeRateDisplay();
renderProducts();
renderCart();
loadProducts();
updateExchangeRate();
window.setInterval(updateExchangeRate, 15 * 60 * 1000);