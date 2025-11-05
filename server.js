// server.js
// API Flujo de Caja - Express + MariaDB (Railway) - Ready for Render

const express = require('express');
const mariadb = require('mariadb');
const cors = require('cors');

const app = express();

/* ===================== Middlewares ===================== */
app.use(cors({
  origin: [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    process.env.FRONTEND_ORIGIN || ''
  ].filter(Boolean),
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  credentials: true
}));
app.use(express.json());

// Logging básico de requests
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    const log = `${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms`;
    if (res.statusCode >= 400) console.error('❌', log);
    else console.log('✅', log);
  });
  next();
});

/* ===================== DB Pool ===================== */
// Variables de entorno requeridas:
// DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME
const pool = mariadb.createPool({
  host: process.env.DB_HOST || 'ballast.proxy.rlwy.net',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'amonplantilla_db',
  connectionLimit: 5,
  connectTimeout: 10000,
  acquireTimeout: 10000,
  timezone: '-04:00'
});

// Verificación al iniciar
//pool.getConnection()
  //.then(async (conn) => {
   // const rows = await conn.query('SELECT DATABASE() AS db');
    //console.log('✅ Conexión OK a DB:', rows[0].db);
    //conn.release();
  //})
 // .catch((err) => {
  //  console.error('❌ Error de conexión a DB:', err.message);
  //});

async function getConnection() {
  return pool.getConnection();
}

function serializeRows(rows) {
  if (!Array.isArray(rows)) return rows;
  return rows.map(row => {
    const out = {};
    for (const k in row) {
      const v = row[k];
      out[k] = typeof v === 'bigint' ? v.toString()
            : (v instanceof Buffer ? v.toString() : v);
    }
    return out;
  });
}

/* ===================== Rutas ===================== */

// Health
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'flujo-caja',
    db: process.env.DB_NAME || 'amonplantilla_db',
    time: new Date().toISOString()
  });
});

/* ---------- Usuarios ---------- */

// Listar usuarios
app.get('/usuarios', async (req, res) => {
  let conn;
  try {
    conn = await getConnection();
    const rows = await conn.query(`
      SELECT id, nombre, rut, cargo, foto, Correo, permisos, area_, tipo_usuario
      FROM usuarios
    `);
    res.json(serializeRows(rows));
  } catch (err) {
    console.error('❌ /usuarios:', err);
    res.status(500).json({ error: err.message });
  } finally { if (conn) conn.release(); }
});

// Login
app.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  let conn;
  try {
    conn = await getConnection();
    const rows = await conn.query(
      `SELECT id, nombre, clave_acceso, tipo_usuario, permisos, Correo
       FROM usuarios
       WHERE Correo = ?`,
      [email]
    );
    if (!rows.length) return res.status(401).json({ error: 'Usuario no encontrado' });

    const user = rows[0];
    if (user.clave_acceso !== password) {
      return res.status(401).json({ error: 'Contraseña incorrecta' });
    }

    res.json({
      success: true,
      user: {
        id: String(user.id),
        nombre: user.nombre,
        correo: user.Correo,
        tipo_usuario: user.tipo_usuario,
        permisos: user.permisos
      }
    });
  } catch (err) {
    console.error('❌ /login:', err);
    res.status(500).json({ error: err.message });
  } finally { if (conn) conn.release(); }
});

// Crear usuario
app.post('/usuarios', async (req, res) => {
  const { nombre, rut, cargo, area_, correo, clave_acceso, permisos, tipo_usuario, foto } = req.body || {};
  if (!nombre || !rut || !correo || !clave_acceso) {
    return res.status(400).json({ error: 'Faltan campos obligatorios.' });
  }
  let conn;
  try {
    conn = await getConnection();
    const result = await conn.query(
      `INSERT INTO usuarios (nombre, rut, cargo, area_, Correo, clave_acceso, permisos, tipo_usuario, foto)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [nombre, rut, cargo, area_, correo, clave_acceso, permisos, tipo_usuario, foto || null]
    );
    res.status(201).json({ success: true, id: String(result.insertId) });
  } catch (err) {
    console.error('❌ POST /usuarios:', err);
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'El RUT o el correo ya están registrados.' });
    }
    res.status(500).json({ error: err.message });
  } finally { if (conn) conn.release(); }
});

/* ---------- Categorías y Subcategorías ---------- */

// Listar categorías
app.get('/categorias', async (req, res) => {
  let conn;
  try {
    conn = await getConnection();
    const rows = await conn.query('SELECT id, nombre FROM categorias ORDER BY nombre');
    res.json(serializeRows(rows));
  } catch (err) {
    console.error('❌ GET /categorias:', err);
    res.status(500).json({ error: err.message });
  } finally { if (conn) conn.release(); }
});

// Crear categoría
app.post('/categorias', async (req, res) => {
  const { nombre } = req.body || {};
  if (!nombre || nombre.trim().length < 3) {
    return res.status(400).json({ error: 'El nombre es requerido y debe tener al menos 3 caracteres' });
  }
  let conn;
  try {
    conn = await getConnection();
    const exists = await conn.query('SELECT id FROM categorias WHERE nombre = ?', [nombre.trim()]);
    if (exists.length) return res.status(400).json({ error: 'Ya existe una categoría con ese nombre' });

    const result = await conn.query('INSERT INTO categorias (nombre) VALUES (?)', [nombre.trim()]);
    res.status(201).json({ id: String(result.insertId), nombre: nombre.trim() });
  } catch (err) {
    console.error('❌ POST /categorias:', err);
    res.status(500).json({ error: err.message });
  } finally { if (conn) conn.release(); }
});

// Subcategorías por usuario
app.get('/usuarios/:id/subcategorias', async (req, res) => {
  const userId = req.params.id;
  let conn;
  try {
    conn = await getConnection();
    const rows = await conn.query(
      `SELECT s.id, s.nombre, s.categoria_id, c.nombre AS categoria
       FROM subcategorias s
       JOIN categorias c ON s.categoria_id = c.id
       WHERE s.usuario_id = ?`,
      [userId]
    );
    res.json(serializeRows(rows));
  } catch (err) {
    console.error('❌ GET /usuarios/:id/subcategorias:', err);
    res.status(500).json({ error: err.message });
  } finally { if (conn) conn.release(); }
});

// Crear subcategoría
app.post('/usuarios/:id/subcategorias', async (req, res) => {
  const userId = req.params.id;
  const { nombre, categoria_id } = req.body || {};
  if (!nombre || nombre.trim().length < 3) {
    return res.status(400).json({ error: 'El nombre es requerido y debe tener al menos 3 caracteres' });
  }
  if (!categoria_id || isNaN(Number(categoria_id))) {
    return res.status(400).json({ error: 'La categoría es requerida' });
  }
  let conn;
  try {
    conn = await getConnection();
    const result = await conn.query(
      'INSERT INTO subcategorias (nombre, categoria_id, usuario_id) VALUES (?, ?, ?)',
      [nombre.trim(), Number(categoria_id), Number(userId)]
    );
    res.status(201).json({ id: String(result.insertId), nombre: nombre.trim(), categoria_id: Number(categoria_id), usuario_id: Number(userId) });
  } catch (err) {
    console.error('❌ POST /usuarios/:id/subcategorias:', err);
    res.status(500).json({ error: err.message });
  } finally { if (conn) conn.release(); }
});

/* ---------- Flujo proyectado (consulta principal) ---------- */

app.get('/usuarios/:id/flujo-proyectado', async (req, res) => {
  const userId = req.params.id;
  let conn;
  try {
    conn = await getConnection();
    const rows = await conn.query(
      `SELECT 
        ef.id AS flujo_id,
        c.nombre AS categoria,
        s.nombre AS subcategoria,
        co.item AS concepto,
        cu.cuenta AS cuenta,
        ef.visibilidad,
        a.id AS auxiliar,
        ef.estado,
        COALESCE(
          ab.fecha_gestion, ac.fecha_gestion, ap.fecha_gestion, ach.fecha_gestion,
          avp.fecha_gestion, acg.fecha_gestion, apr.fecha_gestion, al.fecha_gestion,
          aar.fecha_gestion, ah.fecha_gestion
        ) AS fecha_gestion,
        YEAR(COALESCE(
          ab.fecha_gestion, ac.fecha_gestion, ap.fecha_gestion, ach.fecha_gestion,
          avp.fecha_gestion, acg.fecha_gestion, apr.fecha_gestion, al.fecha_gestion,
          aar.fecha_gestion, ah.fecha_gestion
        )) AS anio,
        MONTH(COALESCE(
          ab.fecha_gestion, ac.fecha_gestion, ap.fecha_gestion, ach.fecha_gestion,
          avp.fecha_gestion, acg.fecha_gestion, apr.fecha_gestion, al.fecha_gestion,
          aar.fecha_gestion, ah.fecha_gestion
        )) AS mes
      FROM estructuraflujo ef
      JOIN categorias c ON ef.categoria_id = c.id
      JOIN subcategorias s ON ef.subcategorias_id = s.id
      JOIN concepto co ON ef.concepto_id = co.id
      JOIN cuentas cu ON ef.cuentas_id = cu.id
      JOIN Auxiliar a ON ef.auxiliar_id = a.id
      LEFT JOIN Auxiliar_banco ab ON a.id = ab.auxiliar_id
      LEFT JOIN Auxiliar_Cobranza ac ON a.id = ac.auxiliar_id
      LEFT JOIN Auxiliar_Proveedores ap ON a.id = ap.auxiliar_id
      LEFT JOIN Auxiliar_Cheques_Cartera ach ON a.id = ach.auxiliar_id
      LEFT JOIN Auxiliar_Ventas_Proyectadas avp ON a.id = avp.auxiliar_id
      LEFT JOIN Auxiliar_Cheques_Girados acg ON a.id = acg.auxiliar_id
      LEFT JOIN Auxiliar_Prestamo_banco apr ON a.id = apr.auxiliar_id
      LEFT JOIN Auxiliar_Leasing al ON a.id = al.auxiliar_id
      LEFT JOIN Auxiliar_Arriendo aar ON a.id = aar.auxiliar_id
      LEFT JOIN Auxiliar_Honorarios ah ON a.id = ah.auxiliar_id
      WHERE ef.usuario_id = ?
      ORDER BY anio, mes, fecha_gestion`,
      [Number(userId)]
    );
    res.json(serializeRows(rows));
  } catch (err) {
    console.error('❌ GET /usuarios/:id/flujo-proyectado:', err);
    res.status(500).json({ error: err.message });
  } finally { if (conn) conn.release(); }
});

/* ===================== Start server ===================== */
const PORT = process.env.PORT || 4000; // Render inyecta PORT
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 API Flujo de Caja escuchando en puerto ${PORT}`);
});
