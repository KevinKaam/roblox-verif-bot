const {
    Client,
    GatewayIntentBits,
    SlashCommandBuilder,
    REST,
    Routes,
    EmbedBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    ActionRowBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ChannelType
} = require("discord.js");

const axios = require("axios");
const express = require("express");
const { MongoClient } = require("mongodb");
const crypto = require("crypto");

// ============================================================
// CONFIGURACIÓN
// ============================================================

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = "1543063272792662084";
const ENCRYPTION_SECRET = process.env.ENCRYPTION_SECRET;
const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI;

const OWNER_ID = "1254918801569349676";

const ROBUX_EMOJI = "<:robux:1434392243896193074>";
const ROBLOX_LOGO = "<:Roblox:1441222073363202078>";
const ROBLOX_VERIFIED = "<:Verificado:1441221673540911196>";
const STATUS_ELIGIBLE = "<:Check:1579232252414402650>";
const STATUS_WAITING = "<:Neutral:1579232450905907250>";
const STATUS_MISSING = "<:No:1579232363458601121>";
const TOP_CROWN = "<a:crown:1474660980884766843>";
const COLORES = { lavanda: 0xDCD6F7, rosa: 0xF6DCE5, celeste: 0xD9ECF7, crema: 0xF7E7B5, menta: 0xCDECCF };
const MONEDAS = { global: { nombre: "Global · USD", simbolo: "$", precio1k: 7 }, mexico: { nombre: "México · MXN", simbolo: "$", precio1k: 120 }, peru: { nombre: "Perú · PEN", simbolo: "S/.", precio1k: 23.5 } };
function dineroBonito(n) { return Number(n).toFixed(2); }
function precioRobux(n, m) { return Number(n) / 1000 * m.precio1k; }
function calcularRobux(n, m) { return Math.floor(Number(n) / m.precio1k * 1000); }
function opcionesMoneda(o) { return o.setName("moneda").setDescription("País o moneda").setRequired(true).addChoices({name:"🌐 Global · USD",value:"global"},{name:"🇲🇽 México · MXN",value:"mexico"},{name:"🇵🇪 Perú · PEN",value:"peru"}); }

const DEFAULT_1K_BASE = 6.60;

const MONGODB_DATABASE = "vanesa_stock";
const MONGODB_COLLECTION = "guild_data";
let mongoClient = null;
let mongoCollection = null;
let databaseCache = null;
let databaseSaveQueue = Promise.resolve();

// ============================================================
// CLIENTE DISCORD
// ============================================================

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds
    ]
});

// ============================================================
// SERVIDOR WEB PARA RENDER
// ============================================================

const app = express();

app.get("/", (req, res) => {
    res.status(200).send(
        "🟢 Vanesa Stock BOT está online."
    );
});

app.get("/health", (req, res) => {
    res.json({
        online: true,
        bot: client.user
            ? client.user.tag
            : null,
        time: new Date().toISOString()
    });
});

app.listen(
    PORT,
    "0.0.0.0",
    () => {
        console.log(
            `🌐 Servidor web activo en puerto ${PORT}`
        );
    }
);

// ============================================================
// COMPROBAR VARIABLES
// ============================================================

console.log(
    "========================================"
);

console.log(
    "       🛍️ VANESA STOCK BOT"
);

console.log(
    "========================================"
);

if (!TOKEN) {
    console.error(
        "❌ Falta DISCORD_TOKEN."
    );
}

if (!CLIENT_ID) {
    console.error(
        "❌ Falta CLIENT_ID."
    );
}

if (!ENCRYPTION_SECRET) {
    console.error(
        "❌ Falta ENCRYPTION_SECRET."
    );
}

// ============================================================
// BASE DE DATOS
// ============================================================

async function conectarBaseDeDatos() {
    if (!MONGODB_URI) {
        throw new Error("Falta la variable MONGODB_URI en las variables de entorno de Discloud.");
    }

    mongoClient = new MongoClient(MONGODB_URI, {
        serverSelectionTimeoutMS: 15000,
        connectTimeoutMS: 15000,
        retryWrites: true
    });

    await mongoClient.connect();
    const database = mongoClient.db(MONGODB_DATABASE);
    mongoCollection = database.collection(MONGODB_COLLECTION);

    // Cada servidor tiene su propio documento para evitar un único documento gigante.
    const documentos = await mongoCollection.find({}).toArray();
    const cargada = {};

    for (const documento of documentos) {
        if (documento.data && typeof documento.data === "object" && !Array.isArray(documento.data)) {
            cargada[String(documento._id)] = documento.data;
        }
    }

    databaseCache = cargada;
    console.log("✅ MongoDB conectado. Se cargaron los datos de " + documentos.length + " servidor(es).");

    if (documentos.length === 0) {
        await mongoCollection.insertOne({
            _id: "vanesa-stock-init",
            data: { initialized: true },
            createdAt: new Date()
        });
        delete databaseCache["vanesa-stock-init"];
        console.log("🗃️ Base de datos de Vanesa Stock inicializada.");
    }
}

function cargarDB() {
    if (!mongoCollection || !databaseCache) {
        throw new Error("DATABASE_NOT_READY");
    }
    return databaseCache;
}

function guardarDB(data) {
    if (!mongoCollection || !databaseCache) {
        throw new Error("DATABASE_NOT_READY");
    }

    databaseCache = data;
    databaseSaveQueue = databaseSaveQueue.then(async () => {
        const operaciones = Object.entries(databaseCache).map(([guildId, guildData]) => ({
            replaceOne: {
                filter: { _id: String(guildId) },
                replacement: {
                    _id: String(guildId),
                    data: guildData,
                    updatedAt: new Date()
                },
                upsert: true
            }
        }));

        if (operaciones.length > 0) {
            await mongoCollection.bulkWrite(operaciones, { ordered: true });
        }
        console.log("💾 Cambios guardados en MongoDB.");
        return true;
    }).catch(error => {
        console.error("❌ No se pudieron guardar los datos en MongoDB:", error);
        throw new Error("DATABASE_WRITE_ERROR");
    });

    return databaseSaveQueue;
}

// ============================================================
// CIFRADO
// ============================================================

function getEncryptionKey() {

    if (!ENCRYPTION_SECRET) {

        throw new Error(
            "ENCRYPTION_SECRET_MISSING"
        );
    }

    return crypto
        .createHash("sha256")
        .update(ENCRYPTION_SECRET)
        .digest();
}

function cifrar(texto) {

    const key =
        getEncryptionKey();

    const iv =
        crypto.randomBytes(16);

    const cipher =
        crypto.createCipheriv(
            "aes-256-cbc",
            key,
            iv
        );

    let encrypted =
        cipher.update(
            texto,
            "utf8",
            "hex"
        );

    encrypted +=
        cipher.final(
            "hex"
        );

    return (
        iv.toString("hex") +
        ":" +
        encrypted
    );
}

function descifrar(texto) {

    const key =
        getEncryptionKey();

    const partes =
        texto.split(":");

    if (
        partes.length !== 2
    ) {

        throw new Error(
            "INVALID_ENCRYPTED_KEY"
        );
    }

    const iv =
        Buffer.from(
            partes[0],
            "hex"
        );

    const decipher =
        crypto.createDecipheriv(
            "aes-256-cbc",
            key,
            iv
        );

    let decrypted =
        decipher.update(
            partes[1],
            "hex",
            "utf8"
        );

    decrypted +=
        decipher.final(
            "utf8"
        );

    return decrypted;
}

// ============================================================
// OWNER
// ============================================================

function esPropietario(interaction) {
    return interaction.user.id === OWNER_ID;
}

// El Owner y el personal autorizado pueden usar los comandos administrativos.
// Solo el Owner principal puede administrar la lista de staff.
function esOwner(interaction) {
    if (esPropietario(interaction)) return true;
    if (!interaction.guild) return false;
    try {
        const db = cargarDB();
        const config = obtenerConfigVanesaStock(db, interaction.guild.id);
        return Array.isArray(config.staffIds) && config.staffIds.includes(interaction.user.id);
    } catch (error) {
        console.error("❌ No se pudo comprobar el staff:", error);
        return false;
    }
}

// ============================================================
// GROUP ID
// ============================================================

function extraerGroupId(input) {

    if (!input) {
        return null;
    }

    const texto =
        input.trim();

    if (
        /^\d+$/.test(texto)
    ) {

        return texto;
    }

    const match =
        texto.match(
            /groups\/(\d+)/i
        );

    if (match) {
        return match[1];
    }

    const numero =
        texto.match(/\d+/);

    return numero
        ? numero[0]
        : null;
}

// ============================================================
// PETICIONES ROBLOX CON REINTENTOS PARA 429 / 503
// ============================================================
async function robloxRequest(method, url, config = {}) {
    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            return await axios({ method, url, timeout: 15000, ...config });
        } catch (error) {
            const status = error.response?.status;
            if (![429, 503].includes(status) || attempt === maxAttempts) throw error;
            const retryHeader = Number(error.response?.headers?.["retry-after"]);
            const waitMs = Number.isFinite(retryHeader) && retryHeader > 0
                ? Math.min(retryHeader * 1000, 30000)
                : Math.min(1000 * (2 ** (attempt - 1)), 15000);
            console.warn(`⚠️ Roblox respondió ${status}; reintento ${attempt}/${maxAttempts} en ${waitMs}ms.`);
            await new Promise(resolve => setTimeout(resolve, waitMs));
        }
    }
}

// ============================================================
// ROBLOX USER ID
// ============================================================

async function obtenerUserId(input) {

    const texto =
        input.trim();

    if (
        /^\d+$/.test(texto)
    ) {

        return texto;
    }

    const urlMatch =
        texto.match(
            /roblox\.com\/users\/(\d+)/i
        );

    if (urlMatch) {
        return urlMatch[1];
    }

    try {

        const response = await robloxRequest(
            "post",
            "https://users.roblox.com/v1/usernames/users",
            {
                data: {
                    usernames: [texto],
                    excludeBannedUsers: true
                },
                timeout: 10000,
                headers: { "Content-Type": "application/json" }
            }
        );

        const usuarios =
            response.data?.data || [];

        if (
            usuarios.length === 0
        ) {

            return null;
        }

        return usuarios[0].id.toString();

    } catch (error) {

        console.error(
            "❌ Error buscando usuario:",
            error.response?.status ||
            error.message
        );

        return null;
    }
}

// ============================================================
// PERFIL PÚBLICO DE ROBLOX (NOMBRE, DISPLAY NAME Y AVATAR)
// ============================================================
async function obtenerPerfilRoblox(userId) {
    const [perfilResponse, avatarResponse] = await Promise.all([
        robloxRequest("get", `https://users.roblox.com/v1/users/${userId}`, { timeout: 15000 }),
        robloxRequest("get", "https://thumbnails.roblox.com/v1/users/avatar-headshot", {
            params: { userIds: userId, size: "150x150", format: "Png", isCircular: "false" },
            timeout: 15000
        })
    ]);

    const perfil = perfilResponse.data || {};
    const avatar = avatarResponse.data?.data?.[0]?.imageUrl || null;
    return {
        id: String(userId),
        username: perfil.name || `Usuario ${userId}`,
        displayName: perfil.displayName || perfil.name || `Usuario ${userId}`,
        avatarUrl: avatar
    };
}

// ============================================================
// ROBLOX PUBLIC API - NO REQUIERE API KEY
// ============================================================

async function obtenerGrupoPublico(groupId) {
    const response = await robloxRequest(
        "get",
        `https://groups.roblox.com/v1/groups/${groupId}`,
        { timeout: 15000 }
    );
    return response.data;
}

async function obtenerGruposUsuarioPublicos(userId) {
    const response = await robloxRequest(
        "get",
        `https://groups.roblox.com/v2/users/${userId}/groups/roles`,
        { timeout: 15000 }
    );
    return response.data?.data || [];
}

// ============================================================
// ROBLOX OPEN CLOUD - GRUPO Y MEMBRESÍA
// La API Key se guarda cifrada por servidor en la base de datos.
// ============================================================

async function obtenerGrupoOpenCloud(groupId, apiKey) {
    try {
        const response = await robloxRequest(
            "get",
            `https://apis.roblox.com/cloud/v2/groups/${groupId}`,
            {
                headers: {
                    "x-api-key": apiKey,
                    "Accept": "application/json"
                },
                timeout: 15000
            }
        );
        return response.data;
    } catch (error) {
        const status = error.response?.status;
        if (status === 401) throw new Error("API_KEY_INVALID");
        if (status === 403) throw new Error("API_KEY_FORBIDDEN");
        if (status === 404) throw new Error("GROUP_NOT_FOUND");
        if (status === 429) throw new Error("ROBLOX_RATE_LIMIT");
        throw error;
    }
}

async function obtenerMembresiaOpenCloud(groupId, userId, apiKey) {
    try {
        const response = await robloxRequest(
            "get",
            `https://apis.roblox.com/cloud/v2/groups/${groupId}/memberships`,
            {
                params: {
                    maxPageSize: 10,
                    filter: `user == 'users/${userId}'`
                },
                headers: {
                    "x-api-key": apiKey,
                    "Accept": "application/json"
                },
                timeout: 15000
            }
        );
        return (response.data?.groupMemberships || [])[0] || null;
    } catch (error) {
        const status = error.response?.status;
        if (status === 401) throw new Error("API_KEY_INVALID");
        if (status === 403) throw new Error("API_KEY_FORBIDDEN");
        if (status === 404) throw new Error("GROUP_NOT_FOUND");
        if (status === 429) throw new Error("ROBLOX_RATE_LIMIT");
        throw error;
    }
}

function obtenerApiKeyServidor(db, guildId) {
    const cifrada = db[guildId]?.robloxApiKey;
    if (!cifrada) return null;
    return descifrar(cifrada);
}

// ============================================================
// CALCULAR DÍAS
// ============================================================

function calcularDias(createTime) {

    if (!createTime) {
        return null;
    }

    const fecha =
        new Date(createTime);

    if (
        Number.isNaN(
            fecha.getTime()
        )
    ) {

        return null;
    }

    return Math.max(
        0,
        Math.floor(
            (
                Date.now() -
                fecha.getTime()
            ) /
            86400000
        )
    );
}

// ============================================================
// RESULTADO DE GRUPO (MEMBRESÍA PÚBLICA)
// ============================================================

function crearResultado(grupo, config, membership) {
    const groupId = String(grupo.id || config.groupId);
    const nombre = grupo.displayName || grupo.name || config.name || `Grupo ${groupId}`;
    const link = `https://www.roblox.com/groups/${groupId}`;
    const insigniaGrupo = config.verificado ? ROBLOX_VERIFIED : ROBLOX_LOGO;
    const requerido = Number(config.dias || (config.verificado ? 3 : 15));

    if (!membership) {
        return {
            groupId, nombre, link, insigniaGrupo,
            unido: false, dias: null, requerido,
            elegible: false, pendiente: false,
            icono: STATUS_MISSING,
            texto: "No pertenece al grupo"
        };
    }

    const fechaUnion = membership.createTime || null;
    const dias = calcularDias(fechaUnion);
    const roleName = membership.role?.name;

    if (dias === null) {
        return {
            groupId, nombre, link, insigniaGrupo,
            unido: true, dias: null, requerido,
            fechaUnion, elegible: false, pendiente: true,
            icono: STATUS_WAITING,
            texto: `Miembro${roleName ? ` · Rango: ${roleName}` : ""} · No se pudo leer la fecha de ingreso`
        };
    }

    if (dias >= requerido) {
        return {
            groupId, nombre, link, insigniaGrupo,
            unido: true, dias, requerido,
            fechaUnion, elegible: true, pendiente: false,
            icono: STATUS_ELIGIBLE,
            texto: `Cumple ${dias}/${requerido} días${roleName ? ` · Rango: ${roleName}` : ""}`
        };
    }

    return {
        groupId, nombre, link, insigniaGrupo,
        unido: true, dias, requerido,
        fechaUnion, elegible: false, pendiente: true,
        icono: STATUS_WAITING,
        texto: `Lleva ${dias}/${requerido} días · Le faltan ${requerido - dias} días${roleName ? ` · Rango: ${roleName}` : ""}`
    };
}

// ============================================================
// EMBED DE VERIFICACIÓN — DISEÑO RENOVADO
// ============================================================
function crearEmbed(userId, resultados, perfilRoblox) {
    const total = resultados.length;
    const elegibles = resultados.filter(r => r.elegible).length;
    const pendientes = resultados.filter(r => r.pendiente).length;
    const noUnidos = resultados.filter(r => !r.unido && !r.pendiente).length;
    const unidos = resultados.filter(r => r.unido);
    const noUnidosLista = resultados.filter(r => !r.unido && !r.pendiente);

    const renderGrupo = r => `${r.icono} ${r.insigniaGrupo || ROBLOX_LOGO} **[${r.nombre}](${r.link})**\n> ${r.texto}`;
    const dividirEnCampos = (items, titulo) => {
        const bloques = [];
        let actual = "";
        for (const item of items) {
            const candidato = actual ? `${actual}\n\n${item}` : item;
            if (candidato.length > 1024) {
                if (actual) bloques.push(actual);
                actual = item.slice(0, 1024);
            } else actual = candidato;
        }
        if (actual) bloques.push(actual);
        return bloques.map((value, i) => ({
            name: i === 0 ? `${titulo} (${items.length})` : `${titulo} (cont. ${i + 1})`,
            value,
            inline: false
        }));
    };

    const nombre = perfilRoblox.displayName && perfilRoblox.displayName !== perfilRoblox.username
        ? `${perfilRoblox.username} (${perfilRoblox.displayName})`
        : perfilRoblox.username;

    const embed = new EmbedBuilder()
        .setColor(elegibles === total && total > 0 ? 0xCDECCF : (pendientes > 0 ? 0xF7E7B5 : 0xDCD6F7))
        .setTitle("Grupos Roblox")
        .setDescription(`🆔 **ID Roblox:** \`${userId}\`\n\n**Resumen**\n${STATUS_ELIGIBLE} Elegible: **${elegibles} / ${total}**\n${STATUS_MISSING} Sin unirse: **${noUnidos}**\n${STATUS_WAITING} En espera: **${pendientes}**`)
        .addFields(
            ...dividirEnCampos(unidos.map(renderGrupo), "👤 Grupos donde ya está"),
            ...dividirEnCampos(noUnidosLista.map(renderGrupo), "📌 Grupos donde todavía no está")
        );

    embed.setAuthor({ name: nombre, ...(perfilRoblox.avatarUrl ? { iconURL: perfilRoblox.avatarUrl } : {}) });
    if (perfilRoblox.avatarUrl) embed.setThumbnail(perfilRoblox.avatarUrl);
    embed.setFooter({ text: "Vanesa Stock BOT • Verificación de Roblox" }).setTimestamp();
    return embed;
}

// ============================================================
// BOTONES
// ============================================================

function crearBotones(
    resultados
) {

    const filas = [];

    let fila =
        new ActionRowBuilder();

    let cantidad = 0;

    for (
        const resultado
        of resultados
    ) {

        if (
            cantidad >= 5
        ) {

            filas.push(
                fila
            );

            fila =
                new ActionRowBuilder();

            cantidad = 0;
        }

        fila.addComponents(

            new ButtonBuilder()

                .setLabel(
                    resultado.nombre.length > 70
                        ? resultado.nombre.substring(
                            0,
                            67
                        ) + "..."
                        : resultado.nombre
                )

                .setURL(
                    resultado.link
                )

                .setStyle(
                    ButtonStyle.Link
                )
        );

        cantidad++;
    }

    if (
        cantidad > 0
    ) {

        filas.push(
            fila
        );
    }

    return filas;
}

// ============================================================
// TUTORIAL
// ============================================================

function crearTutorial() {

    return new EmbedBuilder()

        .setColor(
            0xDCD6F7
        )

        .setTitle(
            "🔑 Tutorial — Vanesa Stock BOT"
        )

        .setDescription(
            "Configura tu API Key de Roblox una sola vez con `/api`. El bot la guarda cifrada y la reutiliza para todos los grupos de este servidor."
        )

        .addFields(

            {
                name:
                    "1️⃣ Creator Dashboard",

                value:
                    "[Abrir API Keys de Roblox](https://create.roblox.com/dashboard/credentials)"
            },

            {
                name:
                    "2️⃣ Crear API Key",

                value:
                    "Pulsa **Create API Key**."
            },

            {
                name:
                    "3️⃣ Seleccionar Group",

                value:
                    "Configura los permisos relacionados con el grupo."
            },

            {
                name:
                    "4️⃣ Permisos",

                value:
                    "Guarda primero la API Key con `/api` y después añade cada grupo por su ID."
            },

            {
                name:
                    "5️⃣ Añadir grupo",

                value:
                    "1. Ejecuta `/api` y pega la clave en el formulario privado.\n2. Usa `/addgroup` con el ID y el estado de verificación."
            },

            {
                name:
                    "⭐ Requisitos",

                value:
                    "🟢 Verificado → **3 días**\n" +
                    "🔴 No verificado → **15 días**"
            },

            {
                name:
                    "⚠️ Seguridad",

                value:
                    "La API Key se almacena cifrada. No la compartas ni la publiques."
            }
        )

        .setFooter({

            text:
                "Vanesa Stock BOT"
        })

        .setTimestamp();
}

// ============================================================
// CONFIG VANESA STOCK
// ============================================================

function obtenerConfigVanesaStock(
    db,
    guildId
) {

    if (
        !db[guildId]
    ) {

        db[guildId] = {};
    }

    if (
        !db[guildId].vanesastock
    ) {

        db[guildId].vanesastock = {

            canalAutovouch:
                null,

            canalComandos:
                null,

            roles: {

                roleBuyer:
                    null,

                role1k:
                    null,

                role10k:
                    null,

                role100k:
                    null,

                role500k:
                    null,

                role1m:
                    null
            },

            precio1k:
                DEFAULT_1K_BASE,

            usuarios: {},
            staffIds: []
        };
    }

    const config =
        db[guildId].vanesastock;

    if (!Array.isArray(config.staffIds)) {
        config.staffIds = [];
    }

    if (!config.roles) {
        config.roles = {};
    }

    if (config.roles.roleBuyer === undefined) {
        config.roles.roleBuyer = null;
    }

    if (!config.usuarios) {
        config.usuarios = {};
    }

    if (
        typeof config.precio1k !==
        "number"
    ) {

        config.precio1k =
            DEFAULT_1K_BASE;
    }

    return config;
}

// ============================================================
// FORMATOS
// ============================================================

function formatearRobux(numero) {

    return Number(
        numero || 0
    ).toLocaleString(
        "en-US"
    );
}

function formatearUSD(numero) {

    return Number(
        numero || 0
    ).toFixed(2);
}

// ============================================================
// CALCULAR PRECIO
// ============================================================

function calcularPrecio(
    cantidad,
    precio1k
) {

    return (
        Number(cantidad) /
        1000
    ) *
    Number(precio1k);
}

// ============================================================
// REFERENCIA
// ============================================================

function crearReferencia() {

    const caracteres =
        "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    let codigo = "";

    for (
        let i = 0;
        i < 7;
        i++
    ) {

        codigo +=
            caracteres[
                Math.floor(
                    Math.random() *
                    caracteres.length
                )
            ];
    }

    return `VSS-${codigo}`;
}

// ============================================================
// RANGOS
// ============================================================

function obtenerRango(
    robux
) {

    const cantidad =
        Number(
            robux || 0
        );

    if (
        cantidad >= 1000000
    ) {

        return {

            nombre:
                "1M Buyer",

            nivel:
                5,

            clave:
                "role1m"
        };
    }

    if (
        cantidad >= 500000
    ) {

        return {

            nombre:
                "500K Buyer",

            nivel:
                4,

            clave:
                "role500k"
        };
    }

    if (
        cantidad >= 100000
    ) {

        return {

            nombre:
                "100K Buyer",

            nivel:
                3,

            clave:
                "role100k"
        };
    }

    if (
        cantidad >= 10000
    ) {

        return {

            nombre:
                "10K Buyer",

            nivel:
                2,

            clave:
                "role10k"
        };
    }

    if (
        cantidad >= 1000
    ) {

        return {

            nombre:
                "1K Buyer",

            nivel:
                1,

            clave:
                "role1k"
        };
    }

    if (cantidad >= 100) {
        return {
            nombre: "Buyer",
            nivel: 1,
            clave: "roleBuyer"
        };
    }

    return {
        nombre: "Sin rango",
        nivel: 0,
        clave: null
    };
}

// ============================================================
// ROLES AUTOMÁTICOS
// ============================================================

async function actualizarRoles(
    guild,
    userId,
    robux,
    config
) {
    try {
        const miembro = await guild.members.fetch(userId);
        if (!miembro) return;

        const cantidad = Number(robux || 0);
        const rangos = [
            { clave: "roleBuyer", minimo: 100, nombre: "Buyer" },
            { clave: "role1k", minimo: 1000, nombre: "1K Buyer" },
            { clave: "role10k", minimo: 10000, nombre: "10K Buyer" },
            { clave: "role100k", minimo: 100000, nombre: "100K Buyer" },
            { clave: "role500k", minimo: 500000, nombre: "500K Buyer" },
            { clave: "role1m", minimo: 1000000, nombre: "1M Buyer" }
        ];

        // Los rangos son acumulativos: nunca quitamos un rol ya ganado.
        for (const rango of rangos) {
            if (cantidad < rango.minimo) continue;

            const roleId = config.roles?.[rango.clave];
            if (!roleId) continue;

            if (miembro.roles.cache.has(roleId)) continue;

            const role = guild.roles.cache.get(roleId);
            if (!role) {
                console.log(`⚠️ No existe el rol configurado para ${rango.nombre}: ${roleId}`);
                continue;
            }

            try {
                await miembro.roles.add(role);
                console.log(`🏆 ${role.name} añadido a ${miembro.user.tag}`);
            } catch (error) {
                console.error(`❌ Error añadiendo el rol ${rango.nombre}:`, error.message);
            }
        }
    } catch (error) {
        console.error("❌ Error actualizando roles:", error);
    }
}
// ============================================================
// AUTOVOUCH
// ============================================================

async function enviarAutovouch(
    guild,
    config,
    usuario,
    compra
) {

    if (
        !config.canalAutovouch
    ) {

        console.log(
            "⚠️ No hay canal de autovouch configurado."
        );

        return;
    }

    const canal =
        guild.channels.cache.get(
            config.canalAutovouch
        );

    if (!canal) {

        console.log(
            "⚠️ Canal de autovouch no encontrado."
        );

        return;
    }

    const rango =
        obtenerRango(
            compra.robuxTotales
        );

    const embed =
        new EmbedBuilder()

            .setColor(
                0xF6DCE5
            )

            .setTitle(
                "🛍️ ¡Nueva compra registrada!"
            )

            .setThumbnail(
                usuario.displayAvatarURL({
                    dynamic: true,
                    size: 256
                })
            )

            .setDescription(
                `**${usuario.username}** ha realizado una compra en **Vanesa Stock**.`
            )

            .addFields(

                {
                    name:
                        "👤 Cliente",

                    value:
                        `${usuario}`,

                    inline:
                        true
                },

                {
                    name:
                        "🧾 Referencia",

                    value:
                        `\`${compra.referencia}\``,

                    inline:
                        true
                },

                {
                    name:
                        "🛒 Compra",

                    value:
                        `${ROBUX_EMOJI} **${formatearRobux(compra.cantidad)} Robux**`,

                    inline:
                        true
                },

                {
                    name:
                        "💵 Precio",

                    value:
                        `**$${formatearUSD(compra.precio)} USD**`,

                    inline:
                        true
                },

                {
                    name:
                        `${ROBUX_EMOJI} Total comprado`,

                    value:
                        `**${formatearRobux(compra.robuxTotales)} Robux**`,

                    inline:
                        true
                },

                {
                    name:
                        "🏆 Rango",

                    value:
                        `**${rango.nombre}**`,

                    inline:
                        true
                }
            )

            .setFooter({

                text:
                    "Vanesa Stock • Autovouch"
            })

            .setTimestamp();

    try {

        await canal.send({

            embeds: [
                embed
            ]
        });

        console.log(
            `🧾 Autovouch enviado para ${usuario.tag}`
        );

    } catch (error) {

        console.error(
            "❌ Error enviando autovouch:",
            error
        );
    }
}

// ============================================================
// PERFIL
// ============================================================

function crearPerfilEmbed(
    usuario,
    datos,
    precioBase
) {

    const robux =
        Number(
            datos?.robuxTotales || 0
        );

    const gastado =
        Number(
            datos?.dineroGastado || 0
        );

    const compras =
        Number(
            datos?.compras || 0
        );

    const rango =
        obtenerRango(
            robux
        );

    return new EmbedBuilder()

        .setColor(
            0xF6DCE5
        )

        .setTitle(
            `🛍️ Perfil de ${usuario.username}`
        )

        .setThumbnail(
            usuario.displayAvatarURL({
                dynamic: true,
                size: 256
            })
        )

        .setDescription(
            `Estadísticas públicas de compras en **Vanesa Stock**.`
        )

        .addFields(

            {
                name:
                    "🏆 Rango",

                value:
                    `**${rango.nombre}**`,

                inline:
                    true
            },

            {
                name:
                    `${ROBUX_EMOJI} Robux totales`,

                value:
                    `**${formatearRobux(robux)}**`,

                inline:
                    true
            },

            {
                name:
                    "🛍️ Compras",

                value:
                    `**${compras}**`,

                inline:
                    true
            },

            {
                name:
                    "💵 Dinero gastado",

                value:
                    `**$${formatearUSD(gastado)} USD**`,

                inline:
                    true
            },

            {
                name:
                    "💰 Precio actual",

                value:
                    `${ROBUX_EMOJI} 1K = **$${formatearUSD(precioBase)} USD**`,

                inline:
                    true
            },

            {
                name:
                    "🆔 Discord",

                value:
                    `\`${usuario.id}\``,

                inline:
                    true
            }
        )

        .setFooter({

            text:
                "Vanesa Stock • Perfil público"
        })

        .setTimestamp();
}

// ============================================================
// PERFIL SIN COMPRAS
// ============================================================

function crearSinComprasEmbed(
    usuario
) {

    return new EmbedBuilder()

        .setColor(
            0xF7E7B5
        )

        .setTitle(
            `🛍️ Perfil de ${usuario.username}`
        )

        .setThumbnail(
            usuario.displayAvatarURL({
                dynamic: true,
                size: 256
            })
        )

        .setDescription(
            `${usuario}\n\n` +
            "⚠️ **No tiene ninguna compra registrada en Vanesa Stock.**"
        )

        .setFooter({

            text:
                "Vanesa Stock • Perfil público"
        })

        .setTimestamp();
}

// ============================================================
// ESTADÍSTICAS DE VENTAS - ZONA HORARIA DE QUEBEC
// ============================================================
const SALES_TIME_ZONE = "America/Toronto";

function fechaLocalQuebec(date = new Date()) {
    const partes = new Intl.DateTimeFormat("en-CA", {
        timeZone: SALES_TIME_ZONE,
        year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(date);
    const valores = Object.fromEntries(partes.map(p => [p.type, p.value]));
    return `${valores.year}-${valores.month}-${valores.day}`;
}

function sumarDiasFecha(fecha, dias) {
    const [y, m, d] = fecha.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d + dias));
    return date.toISOString().slice(0, 10);
}

function inicioSemana(fecha) {
    const [y, m, d] = fecha.split("-").map(Number);
    const dia = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const diferencia = dia === 0 ? -6 : 1 - dia;
    return sumarDiasFecha(fecha, diferencia);
}

function obtenerComprasServidor(config) {
    const compras = [];
    for (const [userId, datos] of Object.entries(config.usuarios || {})) {
        for (const compra of (Array.isArray(datos.historial) ? datos.historial : [])) {
            if (!compra || !compra.fecha) continue;
            const fecha = new Date(compra.fecha);
            if (Number.isNaN(fecha.getTime())) continue;
            compras.push({
                ...compra,
                userId,
                cantidad: Number(compra.cantidad || 0),
                precio: Number(compra.precio || 0),
                fechaLocal: fechaLocalQuebec(fecha)
            });
        }
    }
    return compras;
}

function resumirCompras(compras) {
    return {
        robux: compras.reduce((s, c) => s + c.cantidad, 0),
        ingresos: compras.reduce((s, c) => s + c.precio, 0),
        cantidad: compras.length
    };
}

function campoEstadistica(titulo, resumen) {
    return {
        name: titulo,
        value: `${ROBUX_EMOJI} **${formatearRobux(resumen.robux)} Robux vendidos**\n💵 **$${formatearUSD(resumen.ingresos)} USD ingresados**\n🛍️ **${formatearRobux(resumen.cantidad)} compra(s)**`,
        inline: false
    };
}

function crearEmbedEstadisticas(config) {
    const hoy = fechaLocalQuebec();
    const semanaInicio = inicioSemana(hoy);
    const semanaFin = sumarDiasFecha(semanaInicio, 6);
    const mesInicio = `${hoy.slice(0, 7)}-01`;
    const compras = obtenerComprasServidor(config);
    const dia = resumirCompras(compras.filter(c => c.fechaLocal === hoy));
    const semana = resumirCompras(compras.filter(c => c.fechaLocal >= semanaInicio && c.fechaLocal <= hoy));
    const mes = resumirCompras(compras.filter(c => c.fechaLocal >= mesInicio && c.fechaLocal <= hoy));
    const total = resumirCompras(compras);

    return new EmbedBuilder()
        .setColor(0xDCD6F7)
        .setTitle("📊 ESTADÍSTICAS DE VANESA STOCK")
        .setDescription(`Resumen de ventas · Zona horaria: **Quebec (America/Toronto)**\n📅 Hoy: **${hoy}**\n📆 Semana: **${semanaInicio} al ${semanaFin}** (lunes a domingo; acumulado hasta hoy)\n🗓️ Mes: **${mesInicio} al ${hoy}** (acumulado del mes)`)
        .addFields(
            campoEstadistica("☀️ VENTAS DE HOY", dia),
            campoEstadistica("📆 VENTAS DE ESTA SEMANA", semana),
            campoEstadistica("🗓️ VENTAS DE ESTE MES", mes),
            campoEstadistica("🏆 VENTAS HISTÓRICAS", total)
        )
        .setFooter({ text: "Las estadísticas se calculan desde el historial de compras vigente" })
        .setTimestamp();
}

function recalcularTotalesUsuario(datos) {
    const historial = Array.isArray(datos.historial) ? datos.historial : [];
    datos.robuxTotales = historial.reduce((s, c) => s + Number(c.cantidad || 0), 0);
    datos.dineroGastado = Number(historial.reduce((s, c) => s + Number(c.precio || 0), 0).toFixed(2));
    datos.compras = historial.length;
}

// ============================================================
// REGISTRO DE COMANDOS
// ============================================================

client.once(
    "ready",
    async () => {

        console.log(
            `✅ Conectado como ${client.user.tag}`
        );

        const commands = [

            // ------------------------------------------------
            // USER
            // ------------------------------------------------

            new SlashCommandBuilder()

                .setName(
                    "user"
                )

                .setDescription(
                    "Verifica un usuario de Roblox"
                )

                .addStringOption(
                    option =>
                        option

                            .setName(
                                "usuario"
                            )

                            .setDescription(
                                "Username, ID o URL"
                            )

                            .setRequired(
                                true
                            )
                ),

            // ------------------------------------------------
            // API - CONFIGURAR CLAVE UNA SOLA VEZ POR SERVIDOR
            // ------------------------------------------------
            new SlashCommandBuilder()
                .setName("api")
                .setDescription("Configura de forma privada la API Key de Roblox para este servidor"),

            // ------------------------------------------------
            // ADDGROUP - REQUIERE API KEY CONFIGURADA CON /api
            // ------------------------------------------------
            new SlashCommandBuilder()
                .setName("addgroup")
                .setDescription("Añade un grupo de Roblox y define sus días requeridos")
                .addStringOption(option => option
                    .setName("group_id")
                    .setDescription("ID del grupo de Roblox")
                    .setRequired(true)
                )
                .addStringOption(option => option
                    .setName("verificado")
                    .setDescription("¿El grupo está verificado?")
                    .setRequired(true)
                    .addChoices(
                        { name: "Sí — requiere 3 días", value: "si" },
                        { name: "No — requiere 15 días", value: "no" }
                    )
                ),

            // ------------------------------------------------
            // TUTORIAL
            // ------------------------------------------------

            new SlashCommandBuilder()

                .setName(
                    "tutorial"
                )

                .setDescription(
                    "Tutorial para configurar Roblox"
                ),

            // ------------------------------------------------
            // PERFIL
            // ------------------------------------------------

            new SlashCommandBuilder()

                .setName(
                    "perfil"
                )

                .setDescription(
                    "Muestra tu perfil público de Vanesa Stock"
                ),

            // ------------------------------------------------
            // ADDCOMPRA
            // ------------------------------------------------

            new SlashCommandBuilder()

                .setName(
                    "addcompra"
                )

                .setDescription(
                    "Registra una compra de Robux"
                )

                .addUserOption(
                    option =>
                        option

                            .setName(
                                "usuario"
                            )

                            .setDescription(
                                "Cliente"
                            )

                            .setRequired(
                                true
                            )
                )

                .addIntegerOption(
                    option =>
                        option

                            .setName(
                                "cantidad"
                            )

                            .setDescription(
                                "Cantidad de Robux"
                            )

                            .setMinValue(
                                1
                            )

                            .setRequired(
                                true
                            )
                ),

            // ------------------------------------------------
            // CONFIG
            // ------------------------------------------------

            new SlashCommandBuilder()

                .setName(
                    "config"
                )

                .setDescription(
                    "Configura Vanesa Stock"
                )

                .addChannelOption(
                    option =>
                        option

                            .setName(
                                "canal-autovouch"
                            )

                            .setDescription(
                                "Canal de autovouch"
                            )

                            .addChannelTypes(
                                ChannelType.GuildText
                            )

                            .setRequired(
                                true
                            )
                )

                .addChannelOption(
                    option =>
                        option

                            .setName(
                                "canal-comandos"
                            )

                            .setDescription(
                                "Canal donde se usa /perfil"
                            )

                            .addChannelTypes(
                                ChannelType.GuildText
                            )

                            .setRequired(
                                true
                            )
                )

                .addRoleOption(
                    option =>
                        option
                            .setName("rol-buyer")
                            .setDescription("Rol al llegar a 100 Robux")
                            .setRequired(true)
                )

                .addRoleOption(
                    option =>
                        option

                            .setName(
                                "rol-1k"
                            )

                            .setDescription(
                                "Rol al llegar a 1K"
                            )

                            .setRequired(
                                true
                            )
                )

                .addRoleOption(
                    option =>
                        option

                            .setName(
                                "rol-10k"
                            )

                            .setDescription(
                                "Rol al llegar a 10K"
                            )

                            .setRequired(
                                true
                            )
                )

                .addRoleOption(
                    option =>
                        option

                            .setName(
                                "rol-100k"
                            )

                            .setDescription(
                                "Rol al llegar a 100K"
                            )

                            .setRequired(
                                true
                            )
                )

                .addRoleOption(
                    option =>
                        option

                            .setName(
                                "rol-500k"
                            )

                            .setDescription(
                                "Rol al llegar a 500K"
                            )

                            .setRequired(
                                true
                            )
                )

                .addRoleOption(
                    option =>
                        option

                            .setName(
                                "rol-1m"
                            )

                            .setDescription(
                                "Rol al llegar a 1M"
                            )

                            .setRequired(
                                true
                            )
                ),

            // ------------------------------------------------
            // 1KBASE
            // ------------------------------------------------

            new SlashCommandBuilder()

                .setName(
                    "1kbase"
                )

                .setDescription(
                    "Cambia el precio de 1K Robux"
                )

                .addNumberOption(
                    option =>
                        option

                            .setName(
                                "base"
                            )

                            .setDescription(
                                "Ejemplo: 7.50"
                            )

                            .setMinValue(
                                0.01
                            )

                            .setRequired(
                                true
                            )
                )

            ,
            new SlashCommandBuilder()
                .setName("comprasdata")
                .setDescription("Descarga un respaldo de todas las compras de este servidor"),
            new SlashCommandBuilder()
                .setName("datacompras")
                .setDescription("Restaura las compras desde un respaldo JSON")
                .addAttachmentOption(option => option.setName("archivo").setDescription("Archivo JSON generado por /comprasdata").setRequired(true)),
            new SlashCommandBuilder()
                .setName("estadisticas")
                .setDescription("Muestra las ventas diarias, semanales y mensuales de Vanesa Stock"),
            new SlashCommandBuilder()
                .setName("comprobante")
                .setDescription("Genera un comprobante de una compra registrada")
                .addStringOption(option => option
                    .setName("referencia")
                    .setDescription("Referencia de la compra, por ejemplo VSS-ABCDEFG")
                    .setRequired(true)
                ),
            new SlashCommandBuilder()
                .setName("top")
                .setDescription("Muestra el top 10 de compradores de Vanesa Stock"),
            new SlashCommandBuilder()
                .setName("quitarcompra")
                .setDescription("Elimina una compra usando su referencia")
                .addStringOption(option => option.setName("referencia").setDescription("Referencia VSS-XXXXXXX").setRequired(true)),
            new SlashCommandBuilder()
                .setName("delgroup")
                .setDescription("Elimina un grupo de Roblox configurado")
                .addStringOption(option => option.setName("group_id").setDescription("ID o URL del grupo").setRequired(true))
,
            new SlashCommandBuilder()
                .setName("addstaff")
                .setDescription("Autoriza a una persona para usar los comandos administrativos")
                .addUserOption(o => o.setName("usuario").setDescription("Persona que recibirá acceso de staff").setRequired(true)),
            new SlashCommandBuilder()
                .setName("delstaff")
                .setDescription("Retira el acceso de staff a una persona")
                .addUserOption(o => o.setName("usuario").setDescription("Persona a la que se retirará el acceso").setRequired(true)),
            new SlashCommandBuilder()
                .setName("calcular")
                .setDescription("Calcula cuántos Robux puedes comprar con tu dinero")
                .addStringOption(o => opcionesMoneda(o))
                .addNumberOption(o => o.setName("cantidad").setDescription("Cantidad de dinero").setMinValue(0.01).setRequired(true)),
            new SlashCommandBuilder()
                .setName("precio")
                .setDescription("Calcula el precio de una cantidad de Robux")
                .addIntegerOption(o => o.setName("cantidad").setDescription("Cantidad de Robux").setMinValue(1).setRequired(true))
                .addStringOption(o => opcionesMoneda(o))
        ].map(
            command =>
                command.toJSON()
        );

        const rest =
            new REST({
                version:
                    "10"
            }).setToken(
                TOKEN
            );

        try {

            // ================================================
            // ELIMINAR COMANDOS DEL SERVIDOR DE TESTING
            // Y PUBLICAR UNA SOLA LISTA GLOBAL
            // ================================================

            if (!CLIENT_ID || !/^\d+$/.test(CLIENT_ID)) {
                throw new Error("CLIENT_ID falta o no es válido. Revisa la variable en Discloud.");
            }

            // Limpia los comandos específicos del servidor de testing
            // para evitar que se dupliquen con los comandos globales.
            await rest.put(
                Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
                { body: [] }
            );

            // Publica los comandos globalmente (una sola lista para todos los servidores).
            await rest.put(
                Routes.applicationCommands(CLIENT_ID),
                { body: commands }
            );

            console.log(`✅ ${commands.length} comandos globales registrados.`);
            console.log(`🧹 Comandos específicos eliminados del servidor de testing ${GUILD_ID}.`);
            console.log("📋 Comandos publicados:", commands.map(command => "/" + command.name).join(", "));

        } catch (error) {

            console.error(
                "❌ Error registrando comandos:",
                error
            );
        }
    }
);

// ============================================================
// INTERACCIONES
// ============================================================

client.on(
    "interactionCreate",
    async interaction => {

        // ----------------------------------------------------
        // FORMULARIO PRIVADO PARA GUARDAR API KEY
        // ----------------------------------------------------
        if (interaction.isModalSubmit() && interaction.customId === "kaam_api_key_modal") {
            if (!esOwner(interaction)) {
                return interaction.reply({ content: "❌ Solo el Owner puede guardar la API Key.", ephemeral: true });
            }

            const apiKey = interaction.fields.getTextInputValue("roblox_api_key").trim();
            if (apiKey.length < 12 || /\s/.test(apiKey)) {
                return interaction.reply({ content: "❌ La API Key parece inválida. Comprueba que la copiaste completa y sin espacios.", ephemeral: true });
            }

            await interaction.deferReply({ ephemeral: true });
            try {
                const db = cargarDB();
                const guildId = interaction.guild.id;
                if (!db[guildId]) db[guildId] = {};
                db[guildId].robloxApiKey = cifrar(apiKey);
                db[guildId].robloxApiKeyUpdatedAt = new Date().toISOString();
                await guardarDB(db);
                return interaction.editReply({
                    embeds: [new EmbedBuilder()
                        .setColor(0xCDECCF)
                        .setTitle("🔐 API Key guardada correctamente")
                        .setDescription("La API Key quedó almacenada **cifrada** para este servidor. No tendrás que introducirla al añadir cada grupo.")
                        .addFields(
                            { name: "🔑 Estado", value: "Configurada · Oculta", inline: true },
                            { name: "🏠 Alcance", value: "Solo este servidor", inline: true },
                            { name: "➡️ Siguiente paso", value: "Usa `/addgroup` con el ID y el estado de verificación." }
                        )
                        .setFooter({ text: "Vanesa Stock BOT • Roblox Open Cloud" })
                        .setTimestamp()]
                });
            } catch (error) {
                console.error("❌ ERROR GUARDANDO API KEY:", error);
                return interaction.editReply("❌ No se pudo guardar la API Key. Comprueba que `ENCRYPTION_SECRET` esté configurada en el hosting.");
            }
        }

        if (interaction.isChatInputCommand() && interaction.commandName === "api") {
            if (!esOwner(interaction)) {
                return interaction.reply({ content: "❌ Solo el Owner puede configurar la API Key.", ephemeral: true });
            }
            const modal = new ModalBuilder()
                .setCustomId("kaam_api_key_modal")
                .setTitle("Configurar API Key de Roblox");
            const apiInput = new TextInputBuilder()
                .setCustomId("roblox_api_key")
                .setLabel("Pega aquí tu API Key")
                .setStyle(TextInputStyle.Short)
                .setPlaceholder("API Key de Roblox")
                .setRequired(true)
                .setMinLength(12)
                .setMaxLength(4000);
            modal.addComponents(new ActionRowBuilder().addComponents(apiInput));
            return interaction.showModal(modal);
        }

        if (!interaction.isChatInputCommand()) return;

        if (interaction.commandName === "addstaff" || interaction.commandName === "delstaff") {
            if (!esPropietario(interaction)) {
                return interaction.reply({
                    content: "❌ Solo el Owner principal puede administrar el staff.",
                    ephemeral: true
                });
            }

            const usuario = interaction.options.getUser("usuario", true);
            const db = cargarDB();
            const config = obtenerConfigVanesaStock(db, interaction.guild.id);
            if (!Array.isArray(config.staffIds)) config.staffIds = [];

            if (interaction.commandName === "addstaff") {
                if (usuario.id === OWNER_ID) {
                    return interaction.reply({ content: "ℹ️ Esa persona ya es el Owner principal.", ephemeral: true });
                }
                if (config.staffIds.includes(usuario.id)) {
                    return interaction.reply({ content: "ℹ️ " + usuario + " ya tiene acceso de staff.", ephemeral: true });
                }
                config.staffIds.push(usuario.id);
                await guardarDB(db);
                const embed = new EmbedBuilder()
                    .setColor(0xCDECCF)
                    .setTitle("🛡️ Acceso de staff concedido")
                    .setDescription(usuario + " ahora puede utilizar los comandos administrativos de **Vanesa Stock**.")
                    .addFields(
                        { name: "👤 Miembro", value: usuario.toString() + "\n\x60" + usuario.id + "\x60", inline: true },
                        { name: "🔐 Permisos", value: "Acceso a los comandos del bot", inline: true }
                    )
                    .setFooter({ text: "Vanesa Stock BOT • Gestión de personal" })
                    .setTimestamp();
                return interaction.reply({ embeds: [embed] });
            }

            if (!config.staffIds.includes(usuario.id)) {
                return interaction.reply({ content: "ℹ️ " + usuario + " no figura en la lista de staff.", ephemeral: true });
            }
            config.staffIds = config.staffIds.filter(id => id !== usuario.id);
            await guardarDB(db);
            const embed = new EmbedBuilder()
                .setColor(0xF6DCE5)
                .setTitle("🔒 Acceso de staff retirado")
                .setDescription(usuario + " ya no puede utilizar los comandos administrativos de **Vanesa Stock**.")
                .setFooter({ text: "Vanesa Stock BOT • Gestión de personal" })
                .setTimestamp();
            return interaction.reply({ embeds: [embed] });
        }

        if (interaction.commandName === "calcular") {
            const cantidad = interaction.options.getNumber("cantidad", true);
            const moneda = MONEDAS[interaction.options.getString("moneda", true)];
            if (!moneda || !Number.isFinite(cantidad) || cantidad <= 0) return interaction.reply({ content: "🌷 Introduce una cantidad válida.", ephemeral: true });
            const robux = calcularRobux(cantidad, moneda);
            const importe = precioRobux(robux, moneda);
            const restante = Math.max(0, Number((cantidad - importe).toFixed(2)));
            const embed = new EmbedBuilder()
                .setColor(0xDCD6F7)
                .setAuthor({ name: "VANESA STOCK  •  CALCULADORA" })
                .setTitle("💸 ¿Cuántos Robux puedes obtener?")
                .setDescription(
                    "Con un presupuesto de **" + moneda.simbolo + dineroBonito(cantidad) + " " + moneda.nombre.split("·").pop().trim() + "** puedes conseguir:\n\n" +
                    "<:robux:1434392243896193074> **" + formatearRobux(robux) + " ROBUX**\n" +
                    "━━━━━━━━━━━━━━━━━━━━"
                )
                .addFields(
                    { name: "🌍 Región seleccionada", value: "**" + moneda.nombre + "**", inline: true },
                    { name: "🏷️ Tarifa", value: "**" + moneda.simbolo + dineroBonito(moneda.precio1k) + "** / 1.000 Robux", inline: true },
                    { name: "🧾 Total utilizado", value: "**" + moneda.simbolo + dineroBonito(importe) + "**", inline: true },
                    { name: "💰 Saldo restante", value: "**" + moneda.simbolo + dineroBonito(restante) + "**", inline: true }
                )
                .setFooter({ text: "Vanesa Stock • Cálculo según la tarifa configurada" })
                .setTimestamp();
            return interaction.reply({ embeds: [embed] });
        }

        if (interaction.commandName === "precio") {
            const cantidad = interaction.options.getInteger("cantidad", true);
            const moneda = MONEDAS[interaction.options.getString("moneda", true)];
            if (!moneda || !Number.isSafeInteger(cantidad) || cantidad <= 0) return interaction.reply({ content:"🌷 Introduce una cantidad válida de Robux.",ephemeral:true });
            const total = precioRobux(cantidad, moneda);
            const embed = new EmbedBuilder()
                .setColor(0xF6DCE5)
                .setAuthor({ name: "VANESA STOCK  •  LISTA DE PRECIOS" })
                .setTitle("🛍️ Precio de tu compra")
                .setDescription(
                    "Estás consultando el valor de:\n\n" +
                    "<:robux:1434392243896193074> **" + formatearRobux(cantidad) + " ROBUX**\n\n" +
                    "━━━━━━━━━━━━━━━━━━━━\n" +
                    "**TOTAL A PAGAR**\n" +
                    "# " + moneda.simbolo + dineroBonito(total)
                )
                .addFields(
                    { name: "🌍 Región", value: "**" + moneda.nombre + "**", inline: true },
                    { name: "🏷️ Tarifa aplicada", value: "**" + moneda.simbolo + dineroBonito(moneda.precio1k) + "** por cada 1.000 Robux", inline: true },
                    { name: "📦 Cantidad", value: "**" + formatearRobux(cantidad) + " Robux**", inline: true }
                )
                .setFooter({ text: "Vanesa Stock • Precio según la tarifa vigente" })
                .setTimestamp();
            return interaction.reply({ embeds: [embed] });
        }

        // ====================================================
        // TUTORIAL
        // ====================================================

        if (
            interaction.commandName ===
            "tutorial"
        ) {

            if (
                !esOwner(interaction)
            ) {

                return interaction.reply({

                    content:
                        "❌ Solo el Owner puede utilizar este comando.",

                    ephemeral:
                        true
                });
            }

            return interaction.reply({

                embeds: [
                    crearTutorial()
                ],

                ephemeral:
                    true
            });
        }

        // ====================================================
        // ====================================================
        // ADDGROUP - SIN API KEY
        // ====================================================
        // ====================================================
        // ADDGROUP - ID + VERIFICACIÓN (3 O 15 DÍAS)
        // ====================================================
        if (interaction.commandName === "addgroup") {
            if (!esOwner(interaction)) {
                return interaction.reply({
                    content: "❌ Solo el Owner puede utilizar este comando.",
                    ephemeral: true
                });
            }

            const groupInput = interaction.options.getString("group_id", true);
            const groupId = extraerGroupId(groupInput);
            const verificado = interaction.options.getString("verificado", true);
            if (!groupId) {
                return interaction.reply({ content: "❌ Introduce un ID de grupo de Roblox válido.", ephemeral: true });
            }

            const dias = verificado === "si" ? 3 : 15;
            await interaction.deferReply({ ephemeral: true });
            try {
                const db = cargarDB();
                const guildId = interaction.guild.id;
                const apiKey = obtenerApiKeyServidor(db, guildId);
                if (!apiKey) {
                    return interaction.editReply("❌ Primero configura tu API Key con `/api api_key:TU_API_KEY`. Solo tendrás que hacerlo una vez en este servidor.");
                }

                // Esta llamada confirma que la clave tiene acceso al grupo configurado.
                const grupo = await obtenerGrupoOpenCloud(groupId, apiKey);
                const nombre = grupo.displayName || grupo.name || `Grupo ${groupId}`;
                if (!db[guildId]) db[guildId] = {};
                db[guildId][groupId] = {
                    ...(db[guildId][groupId] || {}),
                    groupId,
                    name: nombre,
                    dias,
                    verificado: verificado === "si",
                    metodo: "opencloud",
                    addedBy: interaction.user.id,
                    addedAt: new Date().toISOString()
                };
                await guardarDB(db);

                return interaction.editReply({
                    embeds: [new EmbedBuilder()
                        .setColor(0xCDECCF)
                        .setTitle("✅ Grupo configurado correctamente")
                        .setDescription(`**${nombre}** quedó añadido y conectado a Roblox Open Cloud.`)
                        .addFields(
                            { name: "🆔 Group ID", value: `\`${groupId}\``, inline: true },
                            { name: "⭐ Verificado", value: verificado === "si" ? "Sí" : "No", inline: true },
                            { name: "⏳ Antigüedad requerida", value: `**${dias} días**`, inline: true },
                            { name: "🔐 API Key", value: "Usando la clave guardada con `/api`", inline: false }
                        )
                        .setURL(`https://www.roblox.com/groups/${groupId}`)
                        .setFooter({ text: "Vanesa Stock BOT • Roblox Open Cloud" })
                        .setTimestamp()]
                });
            } catch (error) {
                console.error("❌ ERROR ADDGROUP:", error.response?.status, error.message);
                const mensajes = {
                    API_KEY_INVALID: "❌ La API Key guardada es inválida. Vuelve a configurarla con `/api`.",
                    API_KEY_FORBIDDEN: "❌ La API Key no tiene permisos para consultar ese grupo. Revisa los permisos de Roblox Open Cloud.",
                    GROUP_NOT_FOUND: "❌ No encontré ese grupo. Comprueba el ID.",
                    ROBLOX_RATE_LIMIT: "⏳ Roblox está limitando las consultas. Inténtalo más tarde."
                };
                return interaction.editReply(mensajes[error.message] || "❌ No se pudo consultar el grupo en Roblox. Revisa los permisos de la API Key e inténtalo de nuevo.");
            }
        }

        // USER
        // ====================================================

        if (
            interaction.commandName ===
            "user"
        ) {

            await interaction.deferReply();

            const input =
                interaction.options.getString(
                    "usuario"
                );

            try {

                const userId =
                    await obtenerUserId(
                        input
                    );

                if (!userId) {
                    return interaction.editReply("❌ No encontré ese usuario de Roblox.");
                }

                const perfilRoblox = await obtenerPerfilRoblox(userId);

                const db =
                    cargarDB();

                const guildId =
                    interaction.guild.id;

                const grupos =
                    db[guildId] || {};

                const groupIds =
                    Object.keys(grupos).filter(
                        id => !["vanesastock", "robloxApiKey", "robloxApiKeyUpdatedAt"].includes(id)
                    );

                if (
                    groupIds.length === 0
                ) {

                    return interaction.editReply(
                        "⚠️ No hay grupos configurados. Usa `/addgroup`."
                    );
                }

                const apiKey = obtenerApiKeyServidor(db, guildId);
                if (!apiKey) {
                    return interaction.editReply("❌ Este servidor todavía no tiene una API Key configurada. El Owner debe utilizar `/api`.");
                }

                const resultados = [];
                for (const groupId of groupIds) {
                    const config = grupos[groupId] || {};
                    try {
                        const [grupo, membership] = await Promise.all([
                            obtenerGrupoOpenCloud(groupId, apiKey),
                            obtenerMembresiaOpenCloud(groupId, userId, apiKey)
                        ]);
                        resultados.push(crearResultado(grupo, config, membership));
                    } catch (error) {
                        console.error(`❌ Error verificando grupo ${groupId}:`, error.response?.status || error.message);
                        const nombre = config.name || `Grupo ${groupId}`;
                        resultados.push({
                            groupId,
                            nombre,
                            link: `https://www.roblox.com/groups/${groupId}`,
                            insigniaGrupo: ROBLOX_LOGO,
                            unido: false,
                            dias: null,
                            requerido: Number(config.dias || (config.verificado ? 3 : 15)),
                            elegible: false,
                            pendiente: true,
                            icono: STATUS_WAITING,
                            texto: error.message === "API_KEY_FORBIDDEN"
                                ? "La API Key no tiene permisos para consultar este grupo"
                                : "No se pudo consultar este grupo en Roblox"
                        });
                    }
                }

                return interaction.editReply({

                    embeds: [

                        crearEmbed(
                            userId,
                            resultados,
                            perfilRoblox
                        )
                    ],

                    components:
                        crearBotones(
                            resultados
                        )
                });

            } catch (error) {

                console.error(
                    "❌ ERROR USER:",
                    error
                );

                return interaction.editReply(
                    "❌ Ocurrió un error realizando la verificación."
                );
            }
        }

        // ====================================================
        // CONFIG
        // ====================================================

        if (
            interaction.commandName ===
            "config"
        ) {

            if (
                !esOwner(interaction)
            ) {

                return interaction.reply({

                    content:
                        "❌ Solo el Owner puede utilizar este comando.",

                    ephemeral:
                        true
                });
            }

            const canalAutovouch =
                interaction.options.getChannel(
                    "canal-autovouch"
                );

            const canalComandos =
                interaction.options.getChannel(
                    "canal-comandos"
                );

            const rolBuyer =
                interaction.options.getRole("rol-buyer");

            const rol1k =
                interaction.options.getRole(
                    "rol-1k"
                );

            const rol10k =
                interaction.options.getRole(
                    "rol-10k"
                );

            const rol100k =
                interaction.options.getRole(
                    "rol-100k"
                );

            const rol500k =
                interaction.options.getRole(
                    "rol-500k"
                );

            const rol1m =
                interaction.options.getRole(
                    "rol-1m"
                );

            const db =
                cargarDB();

            const guildId =
                interaction.guild.id;

            const config =
                obtenerConfigVanesaStock(
                    db,
                    guildId
                );

            config.canalAutovouch =
                canalAutovouch.id;

            config.canalComandos =
                canalComandos.id;

            config.roles.roleBuyer =
                rolBuyer.id;

            config.roles.role1k =
                rol1k.id;

            config.roles.role10k =
                rol10k.id;

            config.roles.role100k =
                rol100k.id;

            config.roles.role500k =
                rol500k.id;

            config.roles.role1m =
                rol1m.id;

            await guardarDB(
                db
            );

            return interaction.reply({

                embeds: [

                    new EmbedBuilder()

                        .setColor(
                            0xCDECCF
                        )

                        .setTitle(
                            "⚙️ Vanesa Stock configurado"
                        )

                        .setDescription(
                            "La configuración del sistema fue guardada correctamente."
                        )

                        .addFields(

                            {
                                name:
                                    "🧾 Autovouch",

                                value:
                                    `${canalAutovouch}`,

                                inline:
                                    true
                            },

                            {
                                name:
                                    "💬 Comandos",

                                value:
                                    `${canalComandos}`,

                                inline:
                                    true
                            },

                            {
                                name: "🛍️ Buyer · 100+",
                                value: `${rolBuyer}`,
                                inline: true
                            },

                            {
                                name:
                                    `${ROBUX_EMOJI} 1K`,

                                value:
                                    `${rol1k}`,

                                inline:
                                    true
                            },

                            {
                                name:
                                    `${ROBUX_EMOJI} 10K`,

                                value:
                                    `${rol10k}`,

                                inline:
                                    true
                            },

                            {
                                name:
                                    `${ROBUX_EMOJI} 100K`,

                                value:
                                    `${rol100k}`,

                                inline:
                                    true
                            },

                            {
                                name:
                                    `${ROBUX_EMOJI} 500K`,

                                value:
                                    `${rol500k}`,

                                inline:
                                    true
                            },

                            {
                                name:
                                    `${ROBUX_EMOJI} 1M`,

                                value:
                                    `${rol1m}`,

                                inline:
                                    true
                            },

                            {
                                name:
                                    "💰 Precio base",

                                value:
                                    `1K = **$${formatearUSD(config.precio1k)} USD**`
                            }
                        )

                        .setFooter({

                            text:
                                "Vanesa Stock BOT"
                        })

                        .setTimestamp()
                ],

                ephemeral:
                    true
            });
        }

        // ====================================================
        // 1KBASE
        // ====================================================

        if (
            interaction.commandName ===
            "1kbase"
        ) {

            if (
                !esOwner(interaction)
            ) {

                return interaction.reply({

                    content:
                        "❌ Solo el Owner puede utilizar este comando.",

                    ephemeral:
                        true
                });
            }

            const nuevoPrecio =
                interaction.options.getNumber(
                    "base"
                );

            const db =
                cargarDB();

            const guildId =
                interaction.guild.id;

            const config =
                obtenerConfigVanesaStock(
                    db,
                    guildId
                );

            const anterior =
                config.precio1k;

            config.precio1k =
                Number(
                    nuevoPrecio.toFixed(2)
                );

            await guardarDB(
                db
            );

            return interaction.reply({

                embeds: [

                    new EmbedBuilder()

                        .setColor(
                            0xCDECCF
                        )

                        .setTitle(
                            "💰 Precio actualizado"
                        )

                        .setDescription(
                            "El precio base de Vanesa Stock ha sido cambiado correctamente."
                        )

                        .addFields(

                            {
                                name:
                                    "Anterior",

                                value:
                                    `1K = **$${formatearUSD(anterior)} USD**`,

                                inline:
                                    true
                            },

                            {
                                name:
                                    "Nuevo",

                                value:
                                    `1K = **$${formatearUSD(config.precio1k)} USD**`,

                                inline:
                                    true
                            }
                        )

                        .setFooter({

                            text:
                                "Las compras anteriores mantienen su precio original."
                        })

                        .setTimestamp()
                ],

                ephemeral:
                    true
            });
        }

        // ====================================================
        // PERFIL
        // ====================================================

        if (
            interaction.commandName ===
            "perfil"
        ) {

            const db =
                cargarDB();

            const guildId =
                interaction.guild.id;

            const config =
                obtenerConfigVanesaStock(
                    db,
                    guildId
                );

            // -----------------------------------------------
            // SOLO EN CANAL CONFIGURADO
            // -----------------------------------------------

            if (
                config.canalComandos &&
                interaction.channel.id !==
                config.canalComandos
            ) {

                const canal =
                    interaction.guild.channels.cache.get(
                        config.canalComandos
                    );

                return interaction.reply({

                    content:
                        canal
                            ? `❌ El comando \`/perfil\` solamente puede utilizarse en ${canal}.`
                            : "❌ Este comando solamente puede utilizarse en el canal configurado.",

                    ephemeral:
                        true
                });
            }

            const userId =
                interaction.user.id;

            const datos =
                config.usuarios[
                    userId
                ];

            // -----------------------------------------------
            // SIN COMPRAS
            // -----------------------------------------------

            if (
                !datos ||
                Number(
                    datos.robuxTotales || 0
                ) <= 0
            ) {

                // IMPORTANTE:
                // NO ephemeral.
                // El perfil será público.

                return interaction.reply({

                    embeds: [

                        crearSinComprasEmbed(
                            interaction.user
                        )
                    ]
                });
            }

            // -----------------------------------------------
            // CON COMPRAS
            // -----------------------------------------------

            // IMPORTANTE:
            // NO ephemeral.
            // Todo el servidor puede verlo.

            return interaction.reply({

                embeds: [

                    crearPerfilEmbed(
                        interaction.user,
                        datos,
                        config.precio1k
                    )
                ]
            });
        }

        // ====================================================
        // ADDCOMPRA
        // ====================================================

        if (
            interaction.commandName ===
            "addcompra"
        ) {

            if (
                !esOwner(interaction)
            ) {

                return interaction.reply({

                    content:
                        "❌ Solo el Owner puede utilizar este comando.",

                    ephemeral:
                        true
                });
            }

            const usuario =
                interaction.options.getUser(
                    "usuario"
                );

            const cantidad =
                interaction.options.getInteger(
                    "cantidad"
                );

            if (
                cantidad <= 0
            ) {

                return interaction.reply({

                    content:
                        "❌ La cantidad debe ser mayor a 0.",

                    ephemeral:
                        true
                });
            }

            await interaction.deferReply({
                ephemeral:
                    true
            });

            try {

                const db =
                    cargarDB();

                const guildId =
                    interaction.guild.id;

                const config =
                    obtenerConfigVanesaStock(
                        db,
                        guildId
                    );

                // --------------------------------------------
                // CREAR USUARIO
                // --------------------------------------------

                if (
                    !config.usuarios[
                        usuario.id
                    ]
                ) {

                    config.usuarios[
                        usuario.id
                    ] = {

                        robuxTotales:
                            0,

                        dineroGastado:
                            0,

                        compras:
                            0,

                        historial:
                            []
                    };
                }

                const datos =
                    config.usuarios[
                        usuario.id
                    ];

                // --------------------------------------------
                // PRECIO
                // --------------------------------------------

                const precio =
                    calcularPrecio(
                        cantidad,
                        config.precio1k
                    );

                // --------------------------------------------
                // ACTUALIZAR TOTALES
                // --------------------------------------------

                datos.robuxTotales =
                    Number(
                        datos.robuxTotales || 0
                    ) +
                    cantidad;

                datos.dineroGastado =
                    Number(
                        datos.dineroGastado || 0
                    ) +
                    precio;

                datos.compras =
                    Number(
                        datos.compras || 0
                    ) +
                    1;

                // --------------------------------------------
                // REFERENCIA
                // --------------------------------------------

                const referencia =
                    crearReferencia();

                const compra = {

                    referencia,

                    cantidad,

                    precio:
                        Number(
                            precio.toFixed(2)
                        ),

                    precioBase:
                        Number(
                            config.precio1k.toFixed(2)
                        ),

                    robuxTotales:
                        datos.robuxTotales,

                    dineroGastado:
                        Number(
                            datos.dineroGastado.toFixed(2)
                        ),

                    fecha:
                        new Date()
                            .toISOString(),

                    agregadoPor:
                        interaction.user.id
                };

                // --------------------------------------------
                // HISTORIAL
                // --------------------------------------------

                if (
                    !Array.isArray(
                        datos.historial
                    )
                ) {

                    datos.historial =
                        [];
                }

                datos.historial.push(
                    compra
                );

                await guardarDB(
                    db
                );

                // --------------------------------------------
                // ROLES
                // --------------------------------------------

                await actualizarRoles(

                    interaction.guild,

                    usuario.id,

                    datos.robuxTotales,

                    config
                );

                // --------------------------------------------
                // AUTOVOUCH
                // --------------------------------------------

                await enviarAutovouch(

                    interaction.guild,

                    config,

                    usuario,

                    compra
                );

                const rango =
                    obtenerRango(
                        datos.robuxTotales
                    );

                return interaction.editReply({

                    embeds: [

                        new EmbedBuilder()

                            .setColor(
                                0xCDECCF
                            )

                            .setTitle(
                                "✅ Compra registrada"
                            )

                            .setDescription(
                                `La compra de ${usuario} fue registrada correctamente en **Vanesa Stock**.`
                            )

                            .addFields(

                                {
                                    name:
                                        "👤 Cliente",

                                    value:
                                        `${usuario}`,

                                    inline:
                                        true
                                },

                                {
                                    name:
                                        "🧾 Referencia",

                                    value:
                                        `\`${referencia}\``,

                                    inline:
                                        true
                                },

                                {
                                    name:
                                        "🛒 Compra",

                                    value:
                                        `${ROBUX_EMOJI} **${formatearRobux(cantidad)} Robux**`,

                                    inline:
                                        true
                                },

                                {
                                    name:
                                        "💵 Precio",

                                    value:
                                        `**$${formatearUSD(precio)} USD**`,

                                    inline:
                                        true
                                },

                                {
                                    name:
                                        `${ROBUX_EMOJI} Total`,

                                    value:
                                        `**${formatearRobux(datos.robuxTotales)} Robux**`,

                                    inline:
                                        true
                                },

                                {
                                    name:
                                        "🏆 Rango",

                                    value:
                                        `**${rango.nombre}**`,

                                    inline:
                                        true
                                }
                            )

                            .setFooter({

                                text:
                                    "Vanesa Stock • Compra registrada"
                            })

                            .setTimestamp()
                    ]
                });

            } catch (error) {

                console.error(
                    "❌ ERROR ADDCOMPRA:",
                    error
                );

                return interaction.editReply(
                    "❌ Ocurrió un error registrando la compra."
                );
            }
        }

        // ====================================================
        // COMPROBANTE DE COMPRA
        // ====================================================
        if (interaction.commandName === "comprobante") {
            if (!esOwner(interaction)) {
                return interaction.reply({
                    content: "❌ Solo el Owner puede generar comprobantes de compras.",
                    ephemeral: true
                });
            }

            const referencia = interaction.options.getString("referencia", true).trim().toUpperCase();
            if (!/^VSS-[A-Z0-9]{7}$/.test(referencia)) {
                return interaction.reply({
                    content: "❌ La referencia no tiene un formato válido. Ejemplo: `VSS-ABCDEFG`.",
                    ephemeral: true
                });
            }

            await interaction.deferReply();
            try {
                const db = cargarDB();
                const config = obtenerConfigVanesaStock(db, interaction.guild.id);
                let encontrada = null;

                for (const [userId, datos] of Object.entries(config.usuarios || {})) {
                    const historial = Array.isArray(datos.historial) ? datos.historial : [];
                    const compra = historial.find(c => String(c.referencia || "").toUpperCase() === referencia);
                    if (compra) {
                        encontrada = { userId, datos, compra };
                        break;
                    }
                }

                if (!encontrada) {
                    return interaction.editReply({
                        content: `❌ No encontré ninguna compra con la referencia **${referencia}** en este servidor.`
                    });
                }

                const { userId, datos, compra } = encontrada;
                const fechaCompra = new Date(compra.fecha);
                if (Number.isNaN(fechaCompra.getTime())) {
                    return interaction.editReply("❌ La compra existe, pero su fecha guardada no es válida. No puedo generar un comprobante correcto.");
                }

                let cliente = null;
                try { cliente = await client.users.fetch(userId); } catch (_) {}
                const nombreCliente = cliente ? `${cliente.username}${cliente.globalName ? ` (${cliente.globalName})` : ""}` : `Usuario ${userId}`;
                const fechaTexto = new Intl.DateTimeFormat("es-CA", {
                    timeZone: SALES_TIME_ZONE,
                    dateStyle: "long",
                    timeStyle: "short"
                }).format(fechaCompra);

                const embed = new EmbedBuilder()
                    .setColor(0xCDECCF)
                    .setTitle("🧾 COMPROBANTE DE COMPRA")
                    .setDescription(`**VANESA STOCK**\nTu compra figura como registrada en nuestro sistema.\n\n<:Check:1579232252414402650> **COMPRA REGISTRADA**`)
                    .addFields(
                        { name: "🧾 Referencia", value: `\`${referencia}\``, inline: true },
                        { name: "👤 Cliente", value: `<@${userId}>\n${nombreCliente}`, inline: true },
                        { name: `${ROBUX_EMOJI} Robux comprados`, value: `**${formatearRobux(compra.cantidad)} Robux**`, inline: true },
                        { name: "💵 Importe registrado", value: `**$${formatearUSD(compra.precio)} USD**`, inline: true },
                        { name: "📌 Precio base al registrar", value: `1K = **$${formatearUSD(compra.precioBase ?? config.precio1k)} USD**`, inline: true },
                        { name: "📅 Fecha", value: fechaTexto, inline: true },
                        { name: `${ROBUX_EMOJI} Robux acumulados del cliente`, value: `**${formatearRobux(compra.robuxTotales ?? datos.robuxTotales)} Robux**`, inline: true },
                        { name: "🛍️ Compras acumuladas", value: `**${formatearRobux(datos.compras ?? (datos.historial || []).length)}**`, inline: true }
                    )
                    .setFooter({ text: "Vanesa Stock BOT • Comprobante generado a partir del historial de compras" })
                    .setTimestamp(fechaCompra);

                if (cliente) embed.setThumbnail(cliente.displayAvatarURL({ size: 256 }));
                return interaction.editReply({ embeds: [embed] });
            } catch (error) {
                console.error("❌ ERROR COMPROBANTE:", error);
                return interaction.editReply("❌ Ocurrió un error al generar el comprobante. Inténtalo nuevamente.");
            }
        }

        // ====================================================
        // RESPALDO DE COMPRAS (EXPORTAR)
        // ====================================================
        if (interaction.commandName === "comprasdata") {
            if (!esOwner(interaction)) return interaction.reply({ content: "❌ Solo el Owner puede generar respaldos.", ephemeral: true });
            await interaction.deferReply({ ephemeral: true });
            try {
                const db = cargarDB();
                const config = obtenerConfigVanesaStock(db, interaction.guild.id);
                const backup = {
                    app: "Vanesa Stock BOT",
                    type: "vanesastock_purchases_backup",
                    version: 1,
                    guildId: interaction.guild.id,
                    exportedAt: new Date().toISOString(),
                    usuarios: config.usuarios || {}
                };
                const buffer = Buffer.from(JSON.stringify(backup, null, 2), "utf8");
                const archivo = new AttachmentBuilder(buffer, { name: `vanesastock-compras-${interaction.guild.id}-${Date.now()}.json` });
                return interaction.editReply({ content: `✅ Respaldo generado. Incluye el historial de **${Object.keys(backup.usuarios).length} cliente(s)**. Guárdalo fuera del hosting.`, files: [archivo] });
            } catch (error) {
                console.error("❌ ERROR COMPRASDATA:", error);
                return interaction.editReply("❌ No pude generar el respaldo de compras.");
            }
        }

        // ====================================================
        // RESTAURAR COMPRAS DESDE RESPALDO JSON
        // ====================================================
        if (interaction.commandName === "datacompras") {
            if (!esOwner(interaction)) return interaction.reply({ content: "❌ Solo el Owner puede restaurar respaldos.", ephemeral: true });
            await interaction.deferReply({ ephemeral: true });
            try {
                const adjunto = interaction.options.getAttachment("archivo", true);
                if (!adjunto.name.toLowerCase().endsWith(".json") || adjunto.size > 20 * 1024 * 1024) {
                    return interaction.editReply("❌ Adjunta un archivo `.json` válido de máximo 20 MB.");
                }
                const response = await axios.get(adjunto.url, { responseType: "arraybuffer", timeout: 30000, maxContentLength: 20 * 1024 * 1024 });
                const backup = JSON.parse(Buffer.from(response.data).toString("utf8"));
                if (backup.type !== "vanesastock_purchases_backup" || backup.version !== 1 || !backup.usuarios || typeof backup.usuarios !== "object") {
                    return interaction.editReply("❌ El archivo no parece ser un respaldo válido de Vanesa Stock.");
                }
                if (String(backup.guildId) !== String(interaction.guild.id)) {
                    return interaction.editReply("❌ Este respaldo pertenece a otro servidor. No se importó nada.");
                }

                const db = cargarDB();
                const config = obtenerConfigVanesaStock(db, interaction.guild.id);
                let importadas = 0;
                let duplicadas = 0;
                for (const [userId, datosBackup] of Object.entries(backup.usuarios)) {
                    if (!datosBackup || typeof datosBackup !== "object") continue;
                    if (!config.usuarios[userId]) config.usuarios[userId] = { robuxTotales: 0, dineroGastado: 0, compras: 0, historial: [] };
                    const actual = config.usuarios[userId];
                    if (!Array.isArray(actual.historial)) actual.historial = [];
                    const existentes = new Set(actual.historial.map(c => c.referencia ? `ref:${c.referencia}` : `sig:${c.fecha}|${c.cantidad}|${c.precio}`));
                    for (const compra of (Array.isArray(datosBackup.historial) ? datosBackup.historial : [])) {
                        if (!compra || typeof compra !== "object") continue;
                        const clave = compra.referencia ? `ref:${compra.referencia}` : `sig:${compra.fecha}|${compra.cantidad}|${compra.precio}`;
                        if (existentes.has(clave)) { duplicadas++; continue; }
                        actual.historial.push(compra);
                        existentes.add(clave);
                        importadas++;
                    }
                    recalcularTotalesUsuario(actual);
                }
                await guardarDB(db);
                return interaction.editReply(`✅ **Respaldo restaurado correctamente.**\n\n🛍️ Compras nuevas importadas: **${importadas}**\n♻️ Compras duplicadas omitidas: **${duplicadas}**\n👥 Clientes procesados: **${Object.keys(backup.usuarios).length}**\n\nLas compras que ya existían se conservaron.`);
            } catch (error) {
                console.error("❌ ERROR DATACOMPRAS:", error);
                return interaction.editReply("❌ No se pudo restaurar el respaldo. Comprueba que el JSON esté completo y no modificado.");
            }
        }

        // ====================================================
        // ESTADÍSTICAS DE VENTAS
        // ====================================================
        if (interaction.commandName === "estadisticas") {
            if (!esOwner(interaction)) return interaction.reply({ content: "❌ Solo el Owner puede consultar las estadísticas internas.", ephemeral: true });
            try {
                const db = cargarDB();
                const config = obtenerConfigVanesaStock(db, interaction.guild.id);
                return interaction.reply({ embeds: [crearEmbedEstadisticas(config)], ephemeral: true });
            } catch (error) {
                console.error("❌ ERROR ESTADISTICAS:", error);
                return interaction.reply({ content: "❌ No pude calcular las estadísticas de ventas.", ephemeral: true });
            }
        }

        // ====================================================
        // TOP 10 COMPRADORES
        // ====================================================
        if (interaction.commandName === "top") {
            await interaction.deferReply();
            try {
                const db = cargarDB();
                const config = obtenerConfigVanesaStock(db, interaction.guild.id);
                const ranking = Object.entries(config.usuarios || {})
                    .map(([id, u]) => ({ id, robux: Number(u.robuxTotales || 0), gasto: Number(u.dineroGastado || 0), compras: Number(u.compras || 0) }))
                    .filter(u => Number.isFinite(u.robux) && u.robux > 0)
                    .sort((a, b) => b.robux - a.robux || b.gasto - a.gasto)
                    .slice(0, 10);

                if (!ranking.length) {
                    return interaction.editReply({ content: "📭 **Todavía no hay compras registradas.**\n\n¡Sé el primero en aparecer en el ranking de Vanesa Stock!" });
                }

                const medallas = [TOP_CROWN, "🥈", "🥉"];
                const filas = await Promise.all(ranking.map(async (u, i) => {
                    let user = null;
                    try { user = await client.users.fetch(u.id); } catch (_) {}
                    const nombre = user ? (user.globalName || user.username) : `Usuario ${u.id}`;
                    const puesto = medallas[i] || `**#${i + 1}**`;
                    const perfil = `<@${u.id}>`;
                    return `${puesto} **${perfil}** · ${nombre}\n> ${ROBUX_EMOJI} **${formatearRobux(u.robux)} Robux**  •  💵 **$${formatearUSD(u.gasto)} USD**\n> 🛍️ ${u.compras} compra(s)`;
                }));

                const embed = new EmbedBuilder()
                    .setColor(0xF7E7B5)
                    .setTitle("🏆 TOP 10 · VANESA STOCK")
                    .setDescription(`✨ **Los compradores más destacados de este servidor**\n\n${filas.join("\n\n━━━━━━━━━━━━━━━━━━\n\n")}`)
                    .addFields({ name: "📈 Estadísticas del ranking", value: `👥 **${ranking.length}** comprador(es) en el Top 10\n🥇 Ordenado por Robux comprados · 💰 Importes acumulados`, inline: false })
                    .setFooter({ text: `Vanesa Stock BOT • Ranking solicitado por ${interaction.user.username}` })
                    .setTimestamp();

                return interaction.editReply({ embeds: [embed] });
            } catch (error) {
                console.error("❌ ERROR TOP:", error);
                return interaction.editReply({ content: "❌ No pude generar el ranking. Inténtalo de nuevo." });
            }
        }

        // ====================================================
        // QUITAR COMPRA POR REFERENCIA
        // ====================================================
        if (interaction.commandName === "quitarcompra") {
            if (!esOwner(interaction)) return interaction.reply({ content: "❌ Solo el Owner puede utilizar este comando.", ephemeral: true });
            const referencia = interaction.options.getString("referencia").trim().toUpperCase();
            const db = cargarDB();
            const config = obtenerConfigVanesaStock(db, interaction.guild.id);
            let encontrado = null;
            for (const [userId, datos] of Object.entries(config.usuarios || {})) {
                const idx = Array.isArray(datos.historial) ? datos.historial.findIndex(c => String(c.referencia || "").toUpperCase() === referencia) : -1;
                if (idx !== -1) { encontrado = { userId, datos, idx, compra: datos.historial[idx] }; break; }
            }
            if (!encontrado) return interaction.reply({ content: `❌ No encontré la compra **${referencia}** en este servidor.`, ephemeral: true });
            const { userId, datos, idx, compra } = encontrado;
            datos.historial.splice(idx, 1);
            // Recalcular a partir del historial restante para evitar desajustes.
            datos.robuxTotales = datos.historial.reduce((sum, c) => sum + Number(c.cantidad || 0), 0);
            datos.dineroGastado = Number(datos.historial.reduce((sum, c) => sum + Number(c.precio || 0), 0).toFixed(2));
            datos.compras = datos.historial.length;
            datos.historial.forEach(c => { c.robuxTotales = undefined; c.dineroGastado = undefined; });
            await guardarDB(db);
            await actualizarRoles(interaction.guild, userId, datos.robuxTotales, config);
            return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xCDECCF).setTitle("✅ Compra eliminada").setDescription(`Se eliminó la referencia **${referencia}**.`).addFields(
                { name: "Cliente", value: `<@${userId}>`, inline: true },
                { name: "Robux eliminados", value: formatearRobux(compra.cantidad || 0), inline: true },
                { name: "Nuevo total", value: `${formatearRobux(datos.robuxTotales)} Robux`, inline: true }
            ).setTimestamp()], ephemeral: true });
        }

        // ====================================================
        // ELIMINAR GRUPO
        // ====================================================
        if (interaction.commandName === "delgroup") {
            if (!esOwner(interaction)) return interaction.reply({ content: "❌ Solo el Owner puede utilizar este comando.", ephemeral: true });
            const groupId = extraerGroupId(interaction.options.getString("group_id"));
            if (!groupId) return interaction.reply({ content: "❌ No pude reconocer el Group ID.", ephemeral: true });
            const db = cargarDB();
            const guildData = db[interaction.guild.id] || {};
            if (!guildData[groupId]) return interaction.reply({ content: `❌ El grupo \`${groupId}\` no está configurado.`, ephemeral: true });
            const nombre = guildData[groupId].name || `Grupo ${groupId}`;
            delete guildData[groupId];
            db[interaction.guild.id] = guildData;
            await guardarDB(db);
            return interaction.reply({ content: `✅ Se eliminó **${nombre}** (\`${groupId}\`) de la configuración.`, ephemeral: true });
        }
    }
);

// ============================================================
// LOGIN
// ============================================================

async function iniciarBot() {
    try {
        if (!TOKEN) throw new Error("Falta DISCORD_TOKEN.");
        if (!CLIENT_ID) throw new Error("Falta CLIENT_ID.");
        if (!ENCRYPTION_SECRET) throw new Error("Falta ENCRYPTION_SECRET.");

        await conectarBaseDeDatos();
        await client.login(TOKEN);
    } catch (error) {
        console.error("❌ No se pudo iniciar Vanesa Stock:", error);
        process.exit(1);
    }
}

iniciarBot();

process.on("unhandledRejection", error => console.error("❌ Promesa rechazada sin manejar:", error));
process.on("uncaughtException", error => { console.error("❌ Excepción no capturada:", error); });
