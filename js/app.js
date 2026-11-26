// --- CONFIGURACIÓN DE SUPABASE ---
const SUPABASE_URL = 'https://vngketciyiepqfzeubdh.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZuZ2tldGNpeWllcHFmemV1YmRoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0NTc3NDEsImV4cCI6MjExMTAzMzc0MX0.rnWRXpP0Z3-BwmwNqnqx_agKJqR_iiI6yx9r2a4igdQ';
const NOMBRE_TABLA = 'noel';
const BUCKET_NAME = 'documentos';

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// --- REFERENCIAS DEL DOM ---
const loginView = document.getElementById('login-view');
const appView = document.getElementById('app-view');
const loginForm = document.getElementById('login-form');
const btnRegistro = document.getElementById('btn-registro');
const authMsg = document.getElementById('auth-msg');
const appMsg = document.getElementById('app-msg');
const btnLogout = document.getElementById('btn-logout');
const buscador = document.getElementById('buscador');
const docForm = document.getElementById('doc-form');
const listaArchivos = document.getElementById('lista-archivos');
const btnCancelarEdicion = document.getElementById('btn-cancelar-edicion');

let carpetaActiva = 'TODAS';
let documentosCache = [];

// Muestra mensajes de estado o error en pantalla
function mostrarMensaje(elemento, texto, esError = false) {
  elemento.textContent = texto;
  elemento.style.color = esError ? '#dc2626' : '#0f766e';
}

// --- MANEJO Y PROTECCIÓN DE SESIONES ---
function mostrarLogin() {
  loginView.classList.remove('oculto');
  appView.classList.add('oculto');
}

function mostrarApp() {
  loginView.classList.add('oculto');
  appView.classList.remove('oculto');
}

// Verifica si ya existe una sesión activa al cargar o tras iniciar sesión
async function verificarSesion() {
  try {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;

    if (data.session) {
      mostrarApp();
      await cargarDocumentos();
    } else {
      mostrarLogin();
    }
  } catch (err) {
    mostrarMensaje(authMsg, `Error al verificar sesión: ${err.message}`, true);
    mostrarLogin();
  }
}

// Iniciar sesión con correo y contraseña
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;

  try {
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) throw error;

    mostrarMensaje(authMsg, '');
    loginForm.reset();
    await verificarSesion();
  } catch (err) {
    mostrarMensaje(authMsg, `No se pudo iniciar sesión: ${err.message}`, true);
  }
});

// Registrar nuevo usuario desde la página web
btnRegistro.addEventListener('click', async () => {
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;

  if (!email || !password) {
    mostrarMensaje(authMsg, 'Escribe un correo y una contraseña para registrarte.', true);
    return;
  }

  try {
    const { data, error } = await supabaseClient.auth.signUp({ email, password });
    if (error) throw error;

    loginForm.reset();

    if (data.session) {
      mostrarMensaje(authMsg, '');
      await verificarSesion();
    } else {
      mostrarMensaje(
        authMsg,
        'Usuario registrado. Si tienes confirmación por correo activa, confírmalo o inicia sesión.'
      );
    }
  } catch (err) {
    mostrarMensaje(authMsg, `No se pudo registrar: ${err.message}`, true);
  }
});

// Cerrar sesión
btnLogout.addEventListener('click', async () => {
  try {
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;

    documentosCache = [];
    listaArchivos.innerHTML = '';
    mostrarLogin();
  } catch (err) {
    mostrarMensaje(appMsg, `Error al cerrar sesión: ${err.message}`, true);
  }
});

// Protección de sesión en tiempo real ante cambios de autenticación
supabaseClient.auth.onAuthStateChange((_event, session) => {
  if (!session) {
    mostrarLogin();
  }
});

// --- PETICIONES WEB A STORAGE Y TABLA (ASYNC / AWAIT) ---
async function cargarDocumentos() {
  try {
    const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) {
      mostrarLogin();
      return;
    }

    const { data, error } = await supabaseClient
      .from(NOMBRE_TABLA)
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;

    documentosCache = data || [];
    renderizarDocumentos();
  } catch (err) {
    mostrarMensaje(appMsg, `Error al cargar documentos: ${err.message}`, true);
  }
}

async function subirArchivoStorage(file) {
  const partes = file.name.split('.');
  const extension = partes.length > 1 ? partes.pop() : 'bin';
  const rutaArchivo = `${Date.now()}_${Math.random().toString(36).slice(2)}.${extension}`;

  const { error: uploadError } = await supabaseClient.storage
    .from(BUCKET_NAME)
    .upload(rutaArchivo, file);

  if (uploadError) throw uploadError;

  const { data: urlData } = supabaseClient.storage
    .from(BUCKET_NAME)
    .getPublicUrl(rutaArchivo);

  return {
    archivo_path: rutaArchivo,
    archivo_url: urlData.publicUrl
  };
}

// Guardar nuevo documento o editar uno existente
docForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  try {
    const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) {
      mostrarLogin();
      throw new Error('Debes iniciar sesión para realizar esta acción.');
    }

    const idEditar = document.getElementById('doc-id').value;
    const titulo = document.getElementById('titulo').value.trim();
    const tipo_documento = document.getElementById('tipo-documento').value;
    const carpeta = document.getElementById('carpeta').value;
    const archivoFile = document.getElementById('archivo').files[0];

    let datosArchivo = {};
    if (archivoFile) {
      datosArchivo = await subirArchivoStorage(archivoFile);
    }

    if (idEditar) {
      const payloadUpdate = { titulo, tipo_documento, carpeta, ...datosArchivo };
      const { error } = await supabaseClient
        .from(NOMBRE_TABLA)
        .update(payloadUpdate)
        .eq('id', idEditar);

      if (error) throw error;
      mostrarMensaje(appMsg, 'Documento actualizado correctamente.');
    } else {
      const payloadInsert = {
        titulo,
        tipo_documento,
        carpeta,
        user_id: sessionData.session.user.id,
        ...datosArchivo
      };

      const { error } = await supabaseClient
        .from(NOMBRE_TABLA)
        .insert([payloadInsert]);

      if (error) throw error;
      mostrarMensaje(appMsg, 'Documento guardado correctamente.');
    }

    resetearFormulario();
    await cargarDocumentos();
  } catch (err) {
    mostrarMensaje(appMsg, `Error al guardar: ${err.message}`, true);
  }
});

// Cargar datos del registro seleccionado en el formulario para editar
window.prepararEdicion = function (id) {
  const doc = documentosCache.find((item) => item.id === id);
  if (!doc) return;

  document.getElementById('doc-id').value = doc.id;
  document.getElementById('titulo').value = doc.titulo;
  document.getElementById('tipo-documento').value = doc.tipo_documento;
  document.getElementById('carpeta').value = doc.carpeta;
  document.getElementById('form-titulo').textContent = 'Editar documento';
  btnCancelarEdicion.classList.remove('oculto');
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

btnCancelarEdicion.addEventListener('click', resetearFormulario);

function resetearFormulario() {
  docForm.reset();
  document.getElementById('doc-id').value = '';
  document.getElementById('form-titulo').textContent = 'Subir documento o foto';
  btnCancelarEdicion.classList.add('oculto');
}

// Eliminar archivo del Storage y registro de la tabla
window.eliminarDocumento = async function (id, archivoPath) {
  try {
    const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) {
      mostrarLogin();
      throw new Error('Sesión no iniciada.');
    }

    if (archivoPath) {
      const { error: storageError } = await supabaseClient.storage
        .from(BUCKET_NAME)
        .remove([archivoPath]);
      if (storageError) throw storageError;
    }

    const { error: dbError } = await supabaseClient
      .from(NOMBRE_TABLA)
      .delete()
      .eq('id', id);

    if (dbError) throw dbError;

    mostrarMensaje(appMsg, 'Documento eliminado correctamente.');
    await cargarDocumentos();
  } catch (err) {
    mostrarMensaje(appMsg, `Error al eliminar: ${err.message}`, true);
  }
};

// --- FILTROS POR CARPETA Y BUSCADOR ---
document.querySelectorAll('.carpeta-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.carpeta-btn').forEach((b) => b.classList.remove('activo'));
    btn.classList.add('activo');
    carpetaActiva = btn.dataset.carpeta;
    renderizarDocumentos();
  });
});

buscador.addEventListener('input', renderizarDocumentos);

function renderizarDocumentos() {
  const textoBusqueda = buscador.value.trim().toLowerCase();

  const filtrados = documentosCache.filter((doc) => {
    const coincideCarpeta = carpetaActiva === 'TODAS' || doc.carpeta === carpetaActiva;
    const coincideTexto =
      !textoBusqueda ||
      (doc.titulo && doc.titulo.toLowerCase().includes(textoBusqueda)) ||
      (doc.tipo_documento && doc.tipo_documento.toLowerCase().includes(textoBusqueda)) ||
      (doc.carpeta && doc.carpeta.toLowerCase().includes(textoBusqueda));

    return coincideCarpeta && coincideTexto;
  });

  if (filtrados.length === 0) {
    listaArchivos.innerHTML = '<p>No hay documentos para mostrar.</p>';
    return;
  }

  listaArchivos.innerHTML = filtrados
    .map((doc) => {
      const esImagen = doc.archivo_url && /\.(jpg|jpeg|png|gif|webp)(\?|$)/i.test(doc.archivo_url);
      const vistaPrevia = esImagen
        ? `<img src="${doc.archivo_url}" alt="${doc.titulo}" />`
        : doc.archivo_url
        ? `<a href="${doc.archivo_url}" target="_blank" rel="noopener">Ver / descargar archivo</a>`
        : '<span>Sin archivo adjunto</span>';

      return `
        <article class="tarjeta-archivo">
          <div>
            ${vistaPrevia}
            <h3>${doc.titulo}</h3>
            <p><strong>Tipo:</strong> ${doc.tipo_documento}</p>
            <p><strong>Carpeta:</strong> ${doc.carpeta}</p>
          </div>
          <div class="acciones-tarjeta">
            <button type="button" class="btn-editar" onclick="prepararEdicion('${doc.id}')">Editar</button>
            <button type="button" class="btn-eliminar" onclick="eliminarDocumento('${doc.id}', '${doc.archivo_path || ''}')">Eliminar</button>
          </div>
        </article>
      `;
    })
    .join('');
}

// Arranque inicial: comprobar sesión
verificarSesion();
