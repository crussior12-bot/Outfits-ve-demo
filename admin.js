// Panel Supabase: las operaciones administrativas requieren el rol confiable app_metadata.role=admin.
const loginPanel = document.getElementById("login-panel");
const adminPanel = document.getElementById("admin-panel");
const loginForm = document.getElementById("login-form");
const loginMessage = document.getElementById("auth-message");
const loginSubmit = document.getElementById("login-submit");
const loginSignOut = document.getElementById("login-sign-out");
const adminAccount = document.getElementById("admin-account");
const adminEmail = document.getElementById("admin-email");
const signOutButton = document.getElementById("sign-out");
const globalMessage = document.getElementById("admin-global-message");

const rateForm = document.getElementById("rate-form");
const rateInput = document.getElementById("rate-input");
const rateMessage = document.getElementById("rate-message");
const rateSubmit = document.getElementById("rate-submit");

const productForm = document.getElementById("product-form");
const productIdInput = document.getElementById("product-id");
const productFormHeading = document.getElementById("product-form-heading");
const productSubmit = document.getElementById("product-submit");
const productMessage = document.getElementById("product-message");
const productImageUrlInput = document.getElementById("product-image-url");
const productImageFileInput = document.getElementById("product-image-file");
const productImagePreview = document.getElementById("product-image-preview");
const productImageMessage = document.getElementById("product-image-message");
const cancelEditButton = document.getElementById("cancel-edit");
const productsList = document.getElementById("admin-products");
const productsCount = document.getElementById("products-count");

const ordersList = document.getElementById("admin-orders");
const ordersCount = document.getElementById("orders-count");
let activeAdminId = null;
let productImagePreviewObjectUrl = "";
const PRODUCT_IMAGE_BUCKET = "productos";
const MAX_PRODUCT_IMAGE_SIZE = 5 * 1024 * 1024;

function getDatabase() {
    if (typeof db === "undefined" || !db) {
        throw new Error("No se pudo inicializar Supabase. Revisa la carga de supabase-config.js.");
    }
    return db;
}

function setMessage(element, message, isError) {
    element.textContent = message;
    element.classList.toggle("status-error", Boolean(isError));
    element.classList.toggle("status-success", Boolean(message) && !isError);
}

function isAdminSession(session) {
    return Boolean(session && session.user && session.user.app_metadata
        && session.user.app_metadata.role === "admin");
}

async function handleSession(session) {
    const user = session && session.user;
    const isAdmin = isAdminSession(session);
    const userId = isAdmin ? user.id : null;

    loginPanel.hidden = isAdmin;
    adminPanel.hidden = !isAdmin;
    adminAccount.hidden = !isAdmin;
    loginSignOut.classList.toggle("hidden", !user || isAdmin);

    if (!isAdmin) {
        activeAdminId = null;
        if (user) {
            setMessage(loginMessage, "Esta cuenta no tiene app_metadata.role = admin.", true);
        }
        return;
    }

    if (activeAdminId === userId && !adminPanel.hidden) return;
    activeAdminId = userId;
    adminEmail.textContent = user.email || "Administrador";
    setMessage(loginMessage, "", false);
    await Promise.all([loadRate(), loadProducts(), loadOrders()]);
}

async function initializeAuth() {
    try {
        const client = getDatabase();
        const { data, error } = await client.auth.getSession();
        if (error) throw error;
        await handleSession(data.session);
        client.auth.onAuthStateChange((_event, session) => {
            window.setTimeout(() => {
                handleSession(session).catch((error) => {
                    console.error("No se pudo preparar el panel administrativo.", error);
                    setMessage(globalMessage, `Error al cargar el panel: ${error.message}`, true);
                });
            }, 0);
        });
    } catch (error) {
        console.error("No se pudo comprobar la sesión de administración.", error);
        setMessage(loginMessage, `No se pudo conectar con Supabase: ${error.message}`, true);
    }
}

loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    loginSubmit.disabled = true;
    setMessage(loginMessage, "Verificando acceso...", false);
    try {
        const { data, error } = await getDatabase().auth.signInWithPassword({
            email: document.getElementById("login-email").value.trim(),
            password: document.getElementById("login-password").value
        });
        if (error) throw error;
        document.getElementById("login-password").value = "";
        await handleSession(data.session);
        if (!isAdminSession(data.session)) {
            await getDatabase().auth.signOut();
        }
    } catch (error) {
        console.error("No se pudo iniciar sesión en el panel.", error);
        setMessage(loginMessage, `No se pudo iniciar sesión: ${error.message}`, true);
    } finally {
        loginSubmit.disabled = false;
    }
});

async function signOut() {
    try {
        const { error } = await getDatabase().auth.signOut();
        if (error) throw error;
        activeAdminId = null;
        setMessage(loginMessage, "Sesión cerrada.", false);
    } catch (error) {
        console.error("No se pudo cerrar la sesión administrativa.", error);
        setMessage(globalMessage, `No se pudo cerrar la sesión: ${error.message}`, true);
    }
}

signOutButton.addEventListener("click", signOut);
loginSignOut.addEventListener("click", signOut);

async function loadRate() {
    try {
        const { data, error } = await getDatabase()
            .from("configuracion")
            .select("id,tasa_bcv")
            .eq("id", 1)
            .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("No existe la fila id=1 en configuracion.");
        rateInput.value = Number(data.tasa_bcv).toFixed(2);
        setMessage(rateMessage, "", false);
    } catch (error) {
        console.error("No se pudo cargar la tasa de respaldo.", error);
        setMessage(rateMessage, `No se pudo cargar la tasa: ${error.message}`, true);
    }
}

rateForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const rate = Number(rateInput.value);
    if (!Number.isFinite(rate) || rate <= 0) {
        setMessage(rateMessage, "Ingresa una tasa mayor que cero.", true);
        return;
    }

    rateSubmit.disabled = true;
    setMessage(rateMessage, "Guardando tasa...", false);
    try {
        const { data, error } = await getDatabase()
            .from("configuracion")
            .update({ tasa_bcv: Number(rate.toFixed(2)) })
            .eq("id", 1)
            .select("id,tasa_bcv")
            .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("No se actualizó ninguna fila. Verifica que configuracion tenga id=1.");
        rateInput.value = Number(data.tasa_bcv).toFixed(2);
        setMessage(rateMessage, "Tasa de respaldo actualizada.", false);
    } catch (error) {
        console.error("No se pudo actualizar la tasa de respaldo.", error);
        setMessage(rateMessage, `No se pudo guardar la tasa: ${error.message}`, true);
    } finally {
        rateSubmit.disabled = false;
    }
});

function setProductsEmptyMessage(message) {
    productsList.replaceChildren();
    const note = document.createElement("p");
    note.className = "text-sm text-slate-500";
    note.textContent = message;
    productsList.appendChild(note);
}

async function loadProducts() {
    productsCount.textContent = "Cargando catálogo...";
    try {
        const { data, error } = await getDatabase()
            .from("productos")
            .select("id,nombre,categoria,descripcion,tallas,precio_usd,imagen_url,stock,pedido_minimo")
            .order("id", { ascending: true });
        if (error) throw error;

        productsList.replaceChildren();
        productsCount.textContent = `${data.length} ${data.length === 1 ? "producto" : "productos"}`;
        if (data.length === 0) {
            setProductsEmptyMessage("Todavía no hay productos. Agrega el primero con el formulario.");
            return;
        }

        data.forEach((product) => {
            const row = document.getElementById("admin-product-template").content.firstElementChild.cloneNode(true);
            row.querySelector(".admin-product-name").textContent = product.nombre;
            row.querySelector(".admin-product-meta").textContent =
                `${product.categoria} · $${Number(product.precio_usd).toFixed(2)} · Stock: ${product.stock} · Pedido mín.: ${product.pedido_minimo}`;
            row.querySelector(".admin-product-sizes").textContent = `Tallas: ${product.tallas || "No especificadas"}`;
            row.querySelector(".admin-product-description").textContent = product.descripcion || "";
            row.querySelector(".edit-product").addEventListener("click", () => beginProductEdit(product));
            row.querySelector(".delete-product").addEventListener("click", () => deleteProduct(product));
            productsList.appendChild(row);
        });
    } catch (error) {
        console.error("No se pudieron cargar los productos del panel.", error);
        productsCount.textContent = "Error al cargar";
        setProductsEmptyMessage(`No se pudo leer productos: ${error.message}`);
    }
}

function beginProductEdit(product) {
    productIdInput.value = product.id;
    productForm.elements.namedItem("nombre").value = product.nombre || "";
    productForm.elements.namedItem("categoria").value = product.categoria || "Dama";
    productForm.elements.namedItem("descripcion").value = product.descripcion || "";
    productForm.elements.namedItem("tallas").value = Array.isArray(product.tallas)
        ? product.tallas.join(", ")
        : product.tallas || "";
    productForm.elements.namedItem("precio_usd").value = product.precio_usd;
    productImageUrlInput.value = product.imagen_url || "";
    productImageFileInput.value = "";
    showProductImagePreview(productImageUrlInput.value);
    productForm.elements.namedItem("stock").value = product.stock;
    productForm.elements.namedItem("pedido_minimo").value = product.pedido_minimo || 1;
    productFormHeading.textContent = `Editar: ${product.nombre}`;
    productSubmit.textContent = "Guardar cambios";
    cancelEditButton.classList.remove("hidden");
    productForm.scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetProductEdit() {
    productIdInput.value = "";
    productFormHeading.textContent = "Agregar producto";
    productSubmit.textContent = "Guardar producto";
    cancelEditButton.classList.add("hidden");
}

function isSafeImageUrl(value) {
    if (!value) return true;
    try {
        const parsed = new URL(value, window.location.href);
        return ["http:", "https:", "file:"].includes(parsed.protocol);
    } catch (_error) {
        return false;
    }
}

function showProductImagePreview(url, isLocalFile = false) {
    if (productImagePreviewObjectUrl) {
        URL.revokeObjectURL(productImagePreviewObjectUrl);
        productImagePreviewObjectUrl = "";
    }

    if (!url || (!isLocalFile && !isSafeImageUrl(url))) {
        productImagePreview.removeAttribute("src");
        productImagePreview.classList.add("hidden");
        return;
    }

    productImagePreview.onerror = () => {
        productImagePreview.classList.add("hidden");
        setMessage(productImageMessage, "No se pudo cargar la vista previa de esa imagen.", true);
    };
    productImagePreview.onload = () => {
        productImagePreview.classList.remove("hidden");
    };
    productImagePreview.src = url;
    if (isLocalFile) productImagePreviewObjectUrl = url;
}

productImageFileInput.addEventListener("change", () => {
    const file = productImageFileInput.files && productImageFileInput.files[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
        productImageFileInput.value = "";
        showProductImagePreview(productImageUrlInput.value);
        setMessage(productImageMessage, "Selecciona un archivo de imagen válido.", true);
        return;
    }
    if (file.size > MAX_PRODUCT_IMAGE_SIZE) {
        productImageFileInput.value = "";
        showProductImagePreview(productImageUrlInput.value);
        setMessage(productImageMessage, "La imagen supera el límite de 5 MB.", true);
        return;
    }

    showProductImagePreview(URL.createObjectURL(file), true);
    setMessage(productImageMessage, file.name, false);
});

productForm.addEventListener("reset", () => {
    window.setTimeout(() => {
        resetProductEdit();
        showProductImagePreview("");
        setMessage(productImageMessage, "", false);
    }, 0);
});
cancelEditButton.addEventListener("click", () => productForm.reset());

productForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(productForm);
    const price = Number(formData.get("precio_usd"));
    const stock = Number(formData.get("stock"));
    const minOrder = Number(formData.get("pedido_minimo"));
    const imageFile = productImageFileInput.files && productImageFileInput.files[0];
    let imageUrl = String(productImageUrlInput.value || "").trim();

    if (!Number.isFinite(price) || price <= 0 || !Number.isInteger(stock) || stock < 0
        || !Number.isInteger(minOrder) || minOrder < 1) {
        setMessage(productMessage, "Verifica precio, stock y pedido mínimo.", true);
        return;
    }
    if (!imageFile && !isSafeImageUrl(imageUrl)) {
        setMessage(productMessage, "La imagen debe usar una URL http(s) o una ruta local segura.", true);
        return;
    }

    const payload = {
        nombre: String(formData.get("nombre")).trim(),
        categoria: String(formData.get("categoria")),
        descripcion: String(formData.get("descripcion") || "").trim(),
        tallas: String(formData.get("tallas") || "").split(/[,\n;]+/).map((size) => size.trim()).filter(Boolean).join(", "),
        precio_usd: Number(price.toFixed(2)),
        imagen_url: imageUrl,
        stock,
        pedido_minimo: minOrder
    };
    const editId = productIdInput.value;

    productSubmit.disabled = true;
    setMessage(productMessage, editId ? "Actualizando producto..." : "Agregando producto...", false);
    try {
        if (imageFile) {
            setMessage(productMessage, "Subiendo imagen...", false);
            const extensionMatch = imageFile.name.match(/\.([a-z0-9]{1,10})$/i);
            const extension = extensionMatch ? extensionMatch[1].toLowerCase() : "img";
            const objectName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`;
            const bucket = getDatabase().storage.from(PRODUCT_IMAGE_BUCKET);
            const { data: uploadData, error: uploadError } = await bucket.upload(objectName, imageFile, {
                cacheControl: "3600",
                contentType: imageFile.type,
                upsert: false
            });
            if (uploadError) throw uploadError;
            if (!uploadData || !uploadData.path) {
                throw new Error("Supabase no devolvió la ruta de la imagen subida.");
            }

            const { data: publicUrlData } = bucket.getPublicUrl(uploadData.path);
            if (!publicUrlData || !publicUrlData.publicUrl) {
                throw new Error("Supabase no devolvió una URL pública para la imagen.");
            }
            imageUrl = publicUrlData.publicUrl;
            payload.imagen_url = imageUrl;
        }

        const query = editId
            ? getDatabase().from("productos").update(payload).eq("id", editId).select("id").maybeSingle()
            : getDatabase().from("productos").insert(payload).select("id").single();
        const { data, error } = await query;
        if (error) throw error;
        if (!data) throw new Error("No se modificó ningún registro. Verifica los permisos RLS.");

        productForm.reset();
        setMessage(productMessage, editId ? "Producto actualizado." : "Producto agregado.", false);
        await loadProducts();
    } catch (error) {
        console.error("No se pudo guardar el producto.", error);
        setMessage(productMessage, `No se pudo guardar el producto: ${error.message}`, true);
    } finally {
        productSubmit.disabled = false;
    }
});

async function deleteProduct(product) {
    if (!window.confirm(`¿Eliminar "${product.nombre}"?`)) return;
    setMessage(globalMessage, `Eliminando ${product.nombre}...`, false);
    try {
        const { data, error } = await getDatabase()
            .from("productos")
            .delete()
            .eq("id", product.id)
            .select("id")
            .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("No se eliminó ningún registro. Verifica los permisos RLS.");
        setMessage(globalMessage, "Producto eliminado.", false);
        await loadProducts();
    } catch (error) {
        console.error("No se pudo eliminar el producto.", error);
        setMessage(globalMessage, `No se pudo eliminar el producto: ${error.message}`, true);
    }
}

function formatOrderDetail(detail) {
    if (typeof detail === "string") {
        try {
            return JSON.stringify(JSON.parse(detail), null, 2);
        } catch (_error) {
            return detail;
        }
    }
    return JSON.stringify(detail ?? [], null, 2);
}

async function loadOrders() {
    ordersCount.textContent = "Cargando pedidos...";
    try {
        const { data, error } = await getDatabase()
            .from("pedidos")
            .select("id,total_usd,total_bs,detalle,estado,created_at")
            .order("created_at", { ascending: false })
            .limit(100);
        if (error) throw error;

        ordersList.replaceChildren();
        ordersCount.textContent = `${data.length} ${data.length === 1 ? "pedido" : "pedidos"} recientes`;
        if (data.length === 0) {
            const note = document.createElement("p");
            note.className = "text-sm text-slate-500";
            note.textContent = "Todavía no hay pedidos.";
            ordersList.appendChild(note);
            return;
        }

        data.forEach((order) => {
            const row = document.getElementById("admin-order-template").content.firstElementChild.cloneNode(true);
            row.querySelector(".admin-order-title").textContent = `Pedido #${order.id}`;
            const date = order.created_at ? new Date(order.created_at) : null;
            row.querySelector(".admin-order-date").textContent =
                date && !Number.isNaN(date.getTime()) ? date.toLocaleString("es-VE") : "Fecha no disponible";
            row.querySelector(".admin-order-total").textContent =
                `USD $${Number(order.total_usd).toFixed(2)} · Bs. ${Number(order.total_bs).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            row.querySelector(".admin-order-detail").textContent = formatOrderDetail(order.detalle);

            const statusSelect = row.querySelector(".admin-order-status");
            statusSelect.value = order.estado === "Pagado" ? "Pagado" : "Pendiente";
            statusSelect.addEventListener("change", () => updateOrderStatus(order, statusSelect));
            ordersList.appendChild(row);
        });
    } catch (error) {
        console.error("No se pudieron cargar los pedidos.", error);
        ordersCount.textContent = "Error al cargar";
        const note = document.createElement("p");
        note.className = "text-sm status-error";
        note.textContent = `No se pudieron leer los pedidos: ${error.message}`;
        ordersList.replaceChildren(note);
    }
}

async function updateOrderStatus(order, select) {
    const previousStatus = order.estado === "Pagado" ? "Pagado" : "Pendiente";
    select.disabled = true;
    try {
        const { data, error } = await getDatabase()
            .from("pedidos")
            .update({ estado: select.value })
            .eq("id", order.id)
            .select("id")
            .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("No se actualizó ningún pedido. Verifica los permisos RLS.");
        order.estado = select.value;
        setMessage(globalMessage, `Pedido #${order.id}: estado actualizado a ${order.estado}.`, false);
    } catch (error) {
        select.value = previousStatus;
        console.error("No se pudo actualizar el estado del pedido.", error);
        setMessage(globalMessage, `No se pudo actualizar el pedido: ${error.message}`, true);
    } finally {
        select.disabled = false;
    }
}

document.getElementById("reload-products").addEventListener("click", loadProducts);
document.getElementById("reload-orders").addEventListener("click", loadOrders);
initializeAuth();
