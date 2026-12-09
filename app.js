const SUPABASE_URL = "https://lxpmhilcuaoomflgbjfl.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_io1xYe1p2YYdHRpRk110AA_o3Fdg2nL";

const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const ADMIN_PASSWORD = "peres_raw.photography26";
let isAdminLoggedIn = false;
let currentFilter = null;
let photosCache = [];
let draggedPhotoId = null;
let lastWindowWidth = window.innerWidth;

function sortPhotosByOrder(photos) {
    return [...photos].sort((a, b) => {
        const orderA = a.ordem ?? Number.MAX_SAFE_INTEGER;
        const orderB = b.ordem ?? Number.MAX_SAFE_INTEGER;
        if (orderA !== orderB) return orderA - orderB;
        return (b.id || 0) - (a.id || 0);
    });
}

async function fetchPhotos() {
    const { data, error } = await db.from('galeria').select('*');
    if (error) {
        console.error('Erro ao carregar fotos:', error);
        return [];
    }
    return sortPhotosByOrder(data || []);
}

async function getAllCategories() {
    const photos = photosCache.length > 0 ? photosCache : await fetchPhotos();
    const categoriesSet = new Set();
    photos.forEach(p => { if (p.categoria) categoriesSet.add(p.categoria); });
    if (categoriesSet.size === 0) {
        categoriesSet.add('Retratos');
        categoriesSet.add('Eventos');
    }
    return Array.from(categoriesSet);
}

// Compressão leve otimizada para telemóvel (1600px, 0.78 de qualidade)
function compressImageForWeb(file, maxDimension = 1600, quality = 0.78) {
    return new Promise((resolve) => {
        if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') {
            resolve(file);
            return;
        }

        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
                let width = img.naturalWidth;
                let height = img.naturalHeight;

                if (width > maxDimension || height > maxDimension) {
                    if (width >= height) {
                        height = Math.round((height * maxDimension) / width);
                        width = maxDimension;
                    } else {
                        width = Math.round((width * maxDimension) / height);
                        height = maxDimension;
                    }
                }

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                const outputType = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
                const extension = outputType === 'image/webp' ? 'webp' : 'jpg';
                const baseName = file.name.replace(/\.[^/.]+$/, '');

                canvas.toBlob((blob) => {
                    if (!blob || blob.size >= file.size) {
                        resolve(file);
                        return;
                    }
                    const optimizedFile = new File([blob], `${baseName}.${extension}`, {
                        type: outputType,
                        lastModified: Date.now()
                    });
                    resolve(optimizedFile);
                }, outputType, quality);
            };
            img.onerror = () => resolve(file);
            img.src = event.target.result;
        };
        reader.onerror = () => resolve(file);
        reader.readAsDataURL(file);
    });
}

function createPhotoCard(photo) {
    const card = document.createElement('article');
    card.dataset.photoId = photo.id;
    card.className = 'photo-card group relative bg-dark-card rounded-2xl overflow-hidden border border-dark-border hover:border-accent/40 cursor-pointer shadow-lg transition duration-200';

    const imageUrl = photo.url || photo.URL || '';
    const imageTitle = photo.titulo || photo.título || '';

    const adminControls = isAdminLoggedIn
        ? `
            <span class="absolute top-3 left-3 z-20 bg-dark-bg/90 text-accent border border-accent/40 text-[11px] font-normal px-2.5 py-1 rounded-full cursor-grab active:cursor-grabbing select-none">
                ⋮⋮ Arrastar
            </span>
            <button type="button" onclick="event.stopPropagation(); deletePhoto(${photo.id})" class="absolute top-3 right-3 z-20 bg-red-600 hover:bg-red-700 text-white text-xs font-normal px-2.5 py-1 rounded-full shadow-lg">
                Apagar
            </button>
        `
        : '';

    const titleHtml = imageTitle ? `<h3 class="text-sm font-normal text-white mt-0.5">${imageTitle}</h3>` : '';

    card.innerHTML = `
        ${adminControls}
        <img src="${imageUrl}" alt="${imageTitle || 'Fotografia'}" loading="lazy" decoding="async" class="w-full h-auto block">
        <div class="absolute inset-0 bg-gradient-to-t from-dark-bg/90 via-dark-bg/20 to-transparent opacity-0 group-hover:opacity-100 transition duration-300 flex items-end p-4 pointer-events-none">
            <div>
                <span class="text-[11px] font-normal text-accent uppercase tracking-wider">${photo.categoria}</span>
                ${titleHtml}
            </div>
        </div>
    `;

    card.onclick = () => {
        if (draggedPhotoId !== null) return;
        openModal(imageUrl, imageTitle || photo.categoria);
    };

    if (isAdminLoggedIn) {
        card.draggable = true;

        card.addEventListener('dragstart', (e) => {
            draggedPhotoId = photo.id;
            card.classList.add('opacity-50', 'scale-[0.99]');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(photo.id));
        });

        card.addEventListener('dragend', () => {
            card.classList.remove('opacity-50', 'scale-[0.99]');
            document.querySelectorAll('[data-photo-id]').forEach(el => {
                el.classList.remove('ring-2', 'ring-accent');
            });
            draggedPhotoId = null;
        });

        card.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (draggedPhotoId !== null && Number(draggedPhotoId) !== Number(photo.id)) {
                card.classList.add('ring-2', 'ring-accent');
            }
        });

        card.addEventListener('dragleave', () => {
            card.classList.remove('ring-2', 'ring-accent');
        });

        card.addEventListener('drop', async (e) => {
            e.preventDefault();
            card.classList.remove('ring-2', 'ring-accent');
            const sourceId = Number(draggedPhotoId || e.dataTransfer.getData('text/plain'));
            const targetId = Number(photo.id);
            draggedPhotoId = null;

            if (!sourceId || sourceId === targetId) return;
            await reorderCategoryPhotos(sourceId, targetId);
        });
    }

    return card;
}

async function reorderCategoryPhotos(sourceId, targetId) {
    const categoryPhotos = sortPhotosByOrder(
        photosCache.filter(p => p.categoria === currentFilter)
    );

    const fromIndex = categoryPhotos.findIndex(p => Number(p.id) === Number(sourceId));
    const toIndex = categoryPhotos.findIndex(p => Number(p.id) === Number(targetId));

    if (fromIndex === -1 || toIndex === -1) return;

    const [movedItem] = categoryPhotos.splice(fromIndex, 1);
    categoryPhotos.splice(toIndex, 0, movedItem);

    categoryPhotos.forEach((item, index) => {
        item.ordem = index + 1;
    });

    photosCache = sortPhotosByOrder(photosCache);
    await renderGallery(false);

    const hintEl = document.getElementById('adminOrderHint');
    if (hintEl) hintEl.textContent = "A guardar nova ordem na nuvem...";

    for (let i = 0; i < categoryPhotos.length; i++) {
        const item = categoryPhotos[i];
        const { error } = await db
            .from('galeria')
            .update({ ordem: i + 1 })
            .eq('id', item.id);

        if (error) {
            alert("Erro ao guardar a nova ordem: " + error.message);
            if (hintEl) hintEl.textContent = "Erro ao guardar a ordem. Verifica a coluna 'ordem' e política UPDATE no Supabase.";
            return;
        }
    }

    if (hintEl) {
        hintEl.textContent = "Nova ordem guardada com sucesso!";
        setTimeout(() => {
            hintEl.textContent = "Dica: podes arrastar qualquer fotografia por cima de outra na categoria ativa para mudar a ordem.";
        }, 2500);
    }
}

function distributeBalancedColumns(photos, numCols) {
    const cols = Array.from({ length: numCols }, () => []);
    photos.forEach((photo, idx) => {
        cols[idx % numCols].push(photo);
    });
    return cols;
}

async function renderGallery(shouldFetch = true) {
    const container = document.getElementById('galleryContainer');
    const counter = document.getElementById('photoCounter');
    const filtersDiv = document.getElementById('categoryFilters');
    const categorySelect = document.getElementById('photoCategorySelect');

    if (shouldFetch) {
        photosCache = await fetchPhotos();
    }

    const categories = await getAllCategories();

    if (!currentFilter || !categories.includes(currentFilter)) {
        currentFilter = categories[0];
    }

    counter.textContent = `${photosCache.length} Fotografias`;

    filtersDiv.innerHTML = '';
    categories.forEach(cat => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = cat;
        const isActive = currentFilter === cat;
        btn.className = `px-4 py-2 rounded-full text-xs font-normal transition ${isActive ? 'bg-accent text-dark-bg shadow-lg' : 'bg-dark-card text-gray-400 hover:text-white border border-dark-border'}`;
        btn.onclick = () => {
            currentFilter = cat;
            renderGallery(false);
        };
        filtersDiv.appendChild(btn);
    });

    const currentSelectedVal = categorySelect.value;
    categorySelect.innerHTML = '';
    categories.forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        categorySelect.appendChild(opt);
    });
    const otherOpt = document.createElement('option');
    otherOpt.value = 'Outra';
    otherOpt.textContent = 'Outra (Criar nova)...';
    categorySelect.appendChild(otherOpt);

    if (categorySelect.querySelector(`option[value="${currentSelectedVal}"]`)) {
        categorySelect.value = currentSelectedVal;
    }

    const filteredPhotos = sortPhotosByOrder(
        photosCache.filter(p => p.categoria === currentFilter)
    );
    container.innerHTML = '';

    if (filteredPhotos.length === 0) {
        container.innerHTML = `
            <div class="py-16 text-center text-gray-500 text-sm font-light bg-dark-card/40 rounded-2xl border border-dark-border">
                Ainda não existem fotografias nesta categoria.<br>
                <span class="text-xs text-accent">Entra no modo admin (no fundo da página) para adicionar a primeira foto!</span>
            </div>
        `;
        return;
    }

    const numCols = window.innerWidth >= 1024 ? 3 : (window.innerWidth >= 640 ? 2 : 1);
    const cols = distributeBalancedColumns(filteredPhotos, numCols);

    const gridWrapper = document.createElement('div');
    gridWrapper.className = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 items-start';

    cols.forEach(colPhotos => {
        const colEl = document.createElement('div');
        colEl.className = 'flex flex-col gap-6';
        colPhotos.forEach(photo => {
            colEl.appendChild(createPhotoCard(photo));
        });
        gridWrapper.appendChild(colEl);
    });

    container.appendChild(gridWrapper);
}

// Evita re-renderizar no telemóvel quando apenas a barra de endereço sobe/desce ao fazer scroll
window.addEventListener('resize', () => {
    if (window.innerWidth === lastWindowWidth) return;
    lastWindowWidth = window.innerWidth;
    clearTimeout(window._galleryResizeTimer);
    window._galleryResizeTimer = setTimeout(() => {
        if (photosCache.length > 0) renderGallery(false);
    }, 200);
});

function checkCategorySelection() {
    const select = document.getElementById('photoCategorySelect');
    const customDiv = document.getElementById('customCategoryDiv');
    const customInput = document.getElementById('customCategoryInput');

    if (select.value === 'Outra') {
        customDiv.classList.remove('hidden');
        customInput.required = true;
    } else {
        customDiv.classList.add('hidden');
        customInput.required = false;
        customInput.value = '';
    }
}

function openPasswordModal() {
    if (isAdminLoggedIn) {
        document.getElementById('adminPanel').classList.remove('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
    }
    document.getElementById('passwordModal').classList.remove('hidden');
    document.getElementById('passwordModal').classList.add('flex');
    document.getElementById('adminPassInput').focus();
}

function closePasswordModal() {
    document.getElementById('passwordModal').classList.add('hidden');
    document.getElementById('passwordModal').classList.remove('flex');
    document.getElementById('passError').classList.add('hidden');
    document.getElementById('adminPassInput').value = '';
}

function checkPassword(e) {
    e.preventDefault();
    const input = document.getElementById('adminPassInput').value;
    if (input === ADMIN_PASSWORD) {
        isAdminLoggedIn = true;
        closePasswordModal();
        document.getElementById('adminPanel').classList.remove('hidden');
        renderGallery(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
        document.getElementById('passError').classList.remove('hidden');
    }
}

function logoutAdmin() {
    isAdminLoggedIn = false;
    document.getElementById('adminPanel').classList.add('hidden');
    renderGallery(false);
}

async function handleAddPhoto(e) {
    e.preventDefault();
    const fileInput = document.getElementById('photoFile');
    const titleInput = document.getElementById('photoTitle').value.trim();
    const categorySelect = document.getElementById('photoCategorySelect').value;
    const customCategoryInput = document.getElementById('customCategoryInput').value.trim();
    const statusEl = document.getElementById('uploadStatus');
    const submitBtn = document.getElementById('submitBtn');
    
    let finalCategory = categorySelect;
    if (categorySelect === 'Outra' && customCategoryInput) {
        finalCategory = customCategoryInput.charAt(0).toUpperCase() + customCategoryInput.slice(1);
    }

    const originalFile = fileInput.files[0];
    if (!originalFile) return;

    submitBtn.disabled = true;
    statusEl.textContent = "A otimizar imagem para envio rápido...";

    const fileToUpload = await compressImageForWeb(originalFile);

    statusEl.textContent = "A enviar para a nuvem...";

    const fileName = `${Date.now()}-${fileToUpload.name.replace(/[^a-zA-Z0-9.]/g, '_')}`;
    const { error: uploadError } = await db.storage.from('fotos').upload(fileName, fileToUpload, {
        contentType: fileToUpload.type
    });

    if (uploadError) {
        alert("Erro ao carregar imagem: " + uploadError.message);
        submitBtn.disabled = false;
        statusEl.textContent = "";
        return;
    }

    const { data: publicURLData } = db.storage.from('fotos').getPublicUrl(fileName);
    const publicUrl = publicURLData.publicUrl;

    const sameCategoryPhotos = photosCache.filter(p => p.categoria === finalCategory);
    for (let i = 0; i < sameCategoryPhotos.length; i++) {
        await db
            .from('galeria')
            .update({ ordem: i + 2 })
            .eq('id', sameCategoryPhotos[i].id);
    }

    const { error: insertError } = await db.from('galeria').insert([
        {
            titulo: titleInput || 'Sem Título',
            categoria: finalCategory,
            url: publicUrl,
            ordem: 1
        }
    ]);

    if (insertError) {
        alert("Erro ao guardar na base de dados: " + insertError.message);
        submitBtn.disabled = false;
        statusEl.textContent = "";
        return;
    }

    document.getElementById('addPhotoForm').reset();
    document.getElementById('customCategoryDiv').classList.add('hidden');
    statusEl.textContent = "Publicado com sucesso!";
    submitBtn.disabled = false;

    currentFilter = finalCategory;
    await renderGallery(true);
    document.getElementById('galeria').scrollIntoView({ behavior: 'smooth' });
    setTimeout(() => { statusEl.textContent = ""; }, 3000);
}

async function deletePhoto(id) {
    if (!confirm("Tens a certeza que queres apagar esta fotografia?")) return;

    const photo = photosCache.find(p => p.id === id);
    const imageUrl = photo ? (photo.url || photo.URL || '') : '';

    if (imageUrl && imageUrl.includes('/storage/v1/object/public/fotos/')) {
        const filePath = decodeURIComponent(imageUrl.split('/storage/v1/object/public/fotos/')[1].split('?')[0]);
        const { error: storageError } = await db.storage.from('fotos').remove([filePath]);
        if (storageError) {
            console.warn("Aviso ao remover ficheiro do Storage:", storageError.message);
        }
    }

    const { error } = await db.from('galeria').delete().eq('id', id);
    if (error) {
        alert("Erro ao apagar: " + error.message);
        return;
    }

    await renderGallery(true);
}

function openModal(src, caption) {
    const modal = document.getElementById('imageModal');
    document.getElementById('modalImg').src = src;
    document.getElementById('modalCaption').textContent = caption;
    modal.classList.add('flex');
    modal.classList.remove('hidden');
}

function closeModal() {
    const modal = document.getElementById('imageModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
        closeModal();
        closePasswordModal();
    }
});

renderGallery(true);