import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as THREE from 'three';

const CACHE_DIR = path.resolve('.cache/ecorche');
const ECORCHE_GLB = path.join(CACHE_DIR, 'ecorche.glb');
const ECORCHE_JSON = path.join(CACHE_DIR, 'ecorche.structures.json');
const REALISTIC_GLB = path.resolve('public/models/human-realistic.glb');
const MALE_MANNEQUIN_GLB = path.resolve('public/models/mannequin-male.glb');
const FEMALE_MANNEQUIN_GLB = path.resolve('public/models/mannequin-female.glb');

const TEX_DIR = path.resolve('public/textures');
const MODEL_OUT = path.resolve('public/models/ecorche-rigged.glb');

// -----------------------------------------------------------------------------
// 1. Minimal GLB Reader / Writer
// -----------------------------------------------------------------------------
function parseGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const magic = buf.toString('ascii', 0, 4);
  if (magic !== 'glTF') throw new Error(`Not a GLB file: ${filePath}`);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  let bin = Buffer.alloc(0);
  const binHeader = 20 + jsonLen;
  if (binHeader + 8 <= buf.length) {
    const binLen = buf.readUInt32LE(binHeader);
    bin = buf.subarray(binHeader + 8, binHeader + 8 + binLen);
  }
  return { gltf, bin };
}

function getComponentReader(componentType, normalized) {
  switch (componentType) {
    case 5120:
      return { size: 1, read: (dv, o) => (normalized ? Math.max(dv.getInt8(o) / 127, -1) : dv.getInt8(o)) };
    case 5121:
      return { size: 1, read: (dv, o) => (normalized ? dv.getUint8(o) / 255 : dv.getUint8(o)) };
    case 5122:
      return { size: 2, read: (dv, o) => (normalized ? Math.max(dv.getInt16(o, true) / 32767, -1) : dv.getInt16(o, true)) };
    case 5123:
      return { size: 2, read: (dv, o) => (normalized ? dv.getUint16(o, true) / 65535 : dv.getUint16(o, true)) };
    case 5125:
      return { size: 4, read: (dv, o) => dv.getUint32(o, true) };
    case 5126:
      return { size: 4, read: (dv, o) => dv.getFloat32(o, true) };
    default:
      throw new Error(`Unsupported componentType ${componentType}`);
  }
}

const TYPE_NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readAccessor(gltf, bin, accIdx) {
  const acc = gltf.accessors[accIdx];
  const nComp = TYPE_NUM[acc.type];
  const out = new Float32Array(acc.count * nComp);

  if (acc.bufferView !== undefined) {
    const bv = gltf.bufferViews[acc.bufferView];
    const { size, read } = getComponentReader(acc.componentType, Boolean(acc.normalized));
    const stride = bv.byteStride || nComp * size;
    const base = bin.byteOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const dv = new DataView(bin.buffer, base);
    for (let i = 0; i < acc.count; i++) {
      const row = i * stride;
      for (let c = 0; c < nComp; c++) {
        out[i * nComp + c] = read(dv, row + c * size);
      }
    }
  }

  if (acc.sparse) {
    const sp = acc.sparse;
    const idxBv = gltf.bufferViews[sp.indices.bufferView];
    const valBv = gltf.bufferViews[sp.values.bufferView];
    const idxRd = getComponentReader(sp.indices.componentType, false);
    const valRd = getComponentReader(acc.componentType, Boolean(acc.normalized));
    const idxDv = new DataView(bin.buffer, bin.byteOffset + (idxBv.byteOffset || 0) + (sp.indices.byteOffset || 0));
    const valDv = new DataView(bin.buffer, bin.byteOffset + (valBv.byteOffset || 0) + (sp.values.byteOffset || 0));
    for (let k = 0; k < sp.count; k++) {
      const targetIdx = idxRd.read(idxDv, k * idxRd.size);
      for (let c = 0; c < nComp; c++) {
        out[targetIdx * nComp + c] = valRd.read(valDv, (k * nComp + c) * valRd.size);
      }
    }
  }
  return out;
}

function buildNodeWorldMatrices(gltf) {
  const nodes = gltf.nodes || [];
  const parentOf = new Map();
  nodes.forEach((n, idx) => (n.children || []).forEach((c) => parentOf.set(c, idx)));
  const cache = new Map();
  const getWorld = (idx) => {
    if (cache.has(idx)) return cache.get(idx);
    const n = nodes[idx];
    const m = new THREE.Matrix4();
    if (n.matrix) {
      m.fromArray(n.matrix);
    } else {
      const t = n.translation ? new THREE.Vector3(...n.translation) : new THREE.Vector3();
      const r = n.rotation ? new THREE.Quaternion(...n.rotation) : new THREE.Quaternion();
      const s = n.scale ? new THREE.Vector3(...n.scale) : new THREE.Vector3(1, 1, 1);
      m.compose(t, r, s);
    }
    if (parentOf.has(idx)) m.premultiply(getWorld(parentOf.get(idx)));
    cache.set(idx, m);
    return m;
  };
  nodes.forEach((_, idx) => getWorld(idx));
  return { worldMats: cache, parentOf };
}

function writeGlb(filePath, gltf, binBuffers) {
  const chunks = [];
  let byteOffset = 0;
  for (const b of binBuffers) {
    const pad = (4 - (b.byteLength % 4)) % 4;
    chunks.push(b);
    if (pad > 0) chunks.push(Buffer.alloc(pad));
    byteOffset += b.byteLength + pad;
  }
  const binChunk = Buffer.concat(chunks, byteOffset);
  const jsonBufRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBufRaw.byteLength % 4)) % 4;
  const jsonChunk = jsonPad > 0 ? Buffer.concat([jsonBufRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonBufRaw;

  const totalLen = 12 + 8 + jsonChunk.byteLength + 8 + binChunk.byteLength;
  const out = Buffer.alloc(totalLen);
  out.write('glTF', 0, 4, 'ascii');
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(jsonChunk.byteLength, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonChunk.copy(out, 20);
  const binHdr = 20 + jsonChunk.byteLength;
  out.writeUInt32LE(binChunk.byteLength, binHdr);
  out.writeUInt32LE(0x004e4942, binHdr + 4);
  binChunk.copy(out, binHdr + 8);
  fs.writeFileSync(filePath, out);
}

// -----------------------------------------------------------------------------
// 2. Minimal Pure-Node RGBA PNG Encoder
// -----------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcVal = crc32(Buffer.concat([typeBuf, data]));
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function writeRgbPng(filePath, width, height, rgb) {
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 3);
    raw[rowStart] = 0; // filter None
    const srcStart = y * width * 3;
    for (let x = 0; x < width * 3; x++) {
      raw[rowStart + 1 + x] = rgb[srcStart + x];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
  fs.writeFileSync(filePath, png);
}

// -----------------------------------------------------------------------------
// 3. Anatomical Muscle Palette & Classification
// -----------------------------------------------------------------------------
const TENDON_WHITE = [237, 232, 222];

function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const MUSCLE_COLOR_RULES = [
  // Tendons, fasciae, aponeuroses, retinacula -> white
  { test: /tendon|fascia|aponeurosis|retinaculum|iliotibial|linea alba/, color: '#ede8de', isTendon: true },

  // Head & Neck
  { test: /frontalis|procerus/, color: '#e67ac2' },
  { test: /orbicularis oculi/, color: '#e89668' },
  { test: /nasalis|levator labii|zygomaticus|risorius/, color: '#df6b66' },
  { test: /orbicularis oris/, color: '#e5a4cb' },
  { test: /depressor anguli|depressor labii|mentalis/, color: '#c47bd4' },
  { test: /temporalis/, color: '#d97a54' },
  { test: /masseter/, color: '#c6cf63' },
  { test: /sternocleidomastoid/, color: '#e26a63' },
  { test: /omohyoid|sternohyoid|sternothyroid|thyrohyoid/, color: '#7cc987' },
  { test: /splenius|levator scapulae/, color: '#7db7d9' },

  // Torso
  { test: /pectoralis major/, color: '#eb9768' },
  { test: /serratus anterior/, color: '#78d2e3' },
  { test: /rectus abdominis/, color: '#a5df60' },
  { test: /external oblique/, color: '#eda866' },
  { test: /trapezius/, color: '#e26a8b' },
  { test: /latissimus dorsi/, color: '#a389db' },
  { test: /infraspinatus/, color: '#6cbfe0' },
  { test: /teres major/, color: '#e88b5a' },
  { test: /teres minor/, color: '#7ed19a' },

  // Upper Limb
  { test: /deltoid/, color: '#f09152' },
  { test: /biceps brachii/, color: '#ea6c63' },
  { test: /brachialis|coracobrachialis/, color: '#d77ee0' },
  { test: /triceps brachii|anconeus/, color: '#9c8ce3' },
  { test: /brachioradialis/, color: '#99dc68' },
  { test: /pronator teres|flexor carpi radialis|palmaris longus/, color: '#e882a7' },
  { test: /flexor carpi ulnaris|flexor digitorum/, color: '#7dc0e8' },
  { test: /extensor carpi radialis/, color: '#f0b65b' },
  { test: /extensor digitorum|extensor digiti/, color: '#b08ae6' },
  { test: /extensor carpi ulnaris/, color: '#6ecfb0' },
  { test: /abductor pollicis|extensor pollicis|flexor pollicis|lumbricals|interossei|abductor digiti|flexor digiti/, color: '#df6b66' },

  // Pelvis & Thigh
  { test: /gluteus maximus/, color: '#eb785e' },
  { test: /gluteus medius/, color: '#7cc7e8' },
  { test: /tensor fasciae latae/, color: '#a3e072' },
  { test: /sartorius/, color: '#de6eb6' },
  { test: /rectus femoris/, color: '#9a84de' },
  { test: /vastus lateralis/, color: '#7ad4dc' },
  { test: /vastus medialis/, color: '#f0a25e' },
  { test: /adductor|pectineus|gracilis/, color: '#e87e90' },
  { test: /biceps femoris/, color: '#e88e5a' },
  { test: /semitendinosus/, color: '#9ed968' },
  { test: /semimembranosus/, color: '#7eb7e6' },

  // Lower Leg & Foot
  { test: /tibialis anterior/, color: '#df6cb6' },
  { test: /gastrocnemius/, color: '#e86f64' },
  { test: /soleus/, color: '#9b83df' },
  { test: /fibularis/, color: '#eba45b' },
  { test: /extensor digitorum longus|extensor hallucis|flexor digitorum brevis|abductor hallucis/, color: '#75cfe0' },
];

const FALLBACK_PALETTE = [
  '#ea7a6b', '#f0a65d', '#9dd866', '#74cde0', '#9688df', '#df77ba',
];

function getMuscleStyleInfo(name, isBone) {
  if (isBone) {
    return {
      color: TENDON_WHITE,
      redColor: TENDON_WHITE,
      isTendonOrBone: true,
      groupKey: 'bone',
    };
  }
  const lower = name.toLowerCase();
  // Normalize left/right out of groupKey so left & right share clean boundary grouping cleanly
  const cleanGroup = lower
    .replace(/\b(left|right)\b/g, '')
    .replace(/\s*\(\d+\)\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  for (const rule of MUSCLE_COLOR_RULES) {
    if (rule.test.test(lower)) {
      const rgb = hexToRgb(rule.color);
      const redRgb = rule.isTendon ? TENDON_WHITE : [184, 72, 62];
      return {
        color: rgb,
        redColor: redRgb,
        isTendonOrBone: Boolean(rule.isTendon),
        groupKey: cleanGroup,
      };
    }
  }
  let hash = 0;
  for (let i = 0; i < cleanGroup.length; i++) hash = (hash * 31 + cleanGroup.charCodeAt(i)) | 0;
  const fallback = hexToRgb(FALLBACK_PALETTE[Math.abs(hash) % FALLBACK_PALETTE.length]);
  return {
    color: fallback,
    redColor: [184, 72, 62],
    isTendonOrBone: false,
    groupKey: cleanGroup,
  };
}

function classifyEcorcheRegion(name, side, cx, cy) {
  const n = name.toLowerCase();
  if (
    cy > 1.46 ||
    /frontal|occipital|parietal|temporal|zygomatic|maxilla|mandible|nasal|oculi|oris|masseter|mentalis|risorius|buccinator|procerus|sternocleidomastoid|splenius|hyoid|thyroid|atlas|axis|cervical/.test(n)
  ) {
    return 'head';
  }
  const isArmName =
    /deltoid|biceps brachii|triceps brachii|brachialis|coracobrachialis|brachioradialis|pronator|flexor carpi|extensor carpi|palmaris|anconeus|pollicis|digitorum superficialis|digiti minimi of .* hand|lumbricals|interossei of .* hand|retinaculum of .* wrist|humerus|radius|ulna|carpal|metacarpal|hand/.test(n) &&
    !/femoris|foot|toe|hallucis/.test(n);

  if (isArmName || (cy > 0.72 && Math.abs(cx) > 0.195 && !/latissimus|pectoralis|oblique|serratus|gluteus|trapezius/.test(n))) {
    return side === 'left' || cx > 0 ? 'leftArm' : 'rightArm';
  }

  const isLegName =
    /gluteus|tensor fasciae|iliotibial|sartorius|rectus femoris|vastus|adductor|pectineus|gracilis|biceps femoris|semitendinosus|semimembranosus|tibialis|gastrocnemius|soleus|fibularis|calcaneal|calcaneus|talus|patella|femur|tibia|fibula|tarsal|metatarsal|hallucis|toe|foot/.test(n);
  if (isLegName || cy < 0.84) {
    return side === 'left' || cx >= 0 ? 'leftLeg' : 'rightLeg';
  }
  return 'torso';
}

function isSurfaceBoneForTextureBake(name) {
  const n = name.toLowerCase();
  return /frontal|parietal|occipital|temporal|zygomatic|maxilla|mandible|nasal|clavicle|sternum|manubrium|xiphoid|patella|carpal|metacarpal|phalanx.*hand|tarsal|metatarsal|phalanx.*foot|calcaneus|talus|cuboid|navicular|cuneiform|olecranon|acromion|iliac|ilium|ischium|pubis|ulna|radius|tibia|fibula/.test(n);
}

// -----------------------------------------------------------------------------
// 4. Load & Parse Charleeh Ecorche Dataset
// -----------------------------------------------------------------------------
async function ensureEcorcheCached() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  for (const [dest, url] of [
    [ECORCHE_JSON, 'https://raw.githubusercontent.com/Charleeh/ecorche/main/model/ecorche.structures.json'],
    [ECORCHE_GLB, 'https://raw.githubusercontent.com/Charleeh/ecorche/main/model/ecorche.glb'],
  ]) {
    if (!fs.existsSync(dest)) {
      console.log('Fetching', url);
      const res = await fetch(url, { headers: { 'User-Agent': 'antigravity' } });
      if (!res.ok) throw new Error(`Failed ${url}: ${res.status}`);
      fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    }
  }
}

function computePCA1(pts) {
  const n = pts.length / 3;
  if (n < 2) return { mean: [0, 0, 0], dir: [0, 1, 0], minProj: -0.1, maxProj: 0.1 };
  let mx = 0, my = 0, mz = 0;
  for (let i = 0; i < n; i++) {
    mx += pts[i * 3]; my += pts[i * 3 + 1]; mz += pts[i * 3 + 2];
  }
  mx /= n; my /= n; mz /= n;

  // Covariance matrix (symmetric 3x3)
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (let i = 0; i < n; i++) {
    const dx = pts[i * 3] - mx, dy = pts[i * 3 + 1] - my, dz = pts[i * 3 + 2] - mz;
    xx += dx * dx; xy += dx * dy; xz += dx * dz;
    yy += dy * dy; yz += dy * dz; zz += dz * dz;
  }
  // Power iteration for dominant eigenvector
  let vx = 0.23, vy = 0.91, vz = 0.34;
  for (let it = 0; it < 16; it++) {
    const nx = xx * vx + xy * vy + xz * vz;
    const ny = xy * vx + yy * vy + yz * vz;
    const nz = xz * vx + yz * vy + zz * vz;
    const len = Math.hypot(nx, ny, nz) || 1;
    vx = nx / len; vy = ny / len; vz = nz / len;
  }
  let minP = Infinity, maxP = -Infinity;
  for (let i = 0; i < n; i++) {
    const p = (pts[i * 3] - mx) * vx + (pts[i * 3 + 1] - my) * vy + (pts[i * 3 + 2] - mz) * vz;
    if (p < minP) minP = p;
    if (p > maxP) maxP = p;
  }
  return { mean: [mx, my, mz], dir: [vx, vy, vz], minProj: minP, maxProj: maxP };
}

function loadEcorcheData() {
  const { gltf, bin } = parseGlb(ECORCHE_GLB);
  const { worldMats } = buildNodeWorldMatrices(gltf);
  const structures = JSON.parse(fs.readFileSync(ECORCHE_JSON, 'utf8'));
  const metaByName = new Map(structures.map((s) => [s.name, s]));

  const muscleMeshes = [];
  const skeletonMeshes = [];
  const groupIdMap = new Map();
  let nextGroupId = 1;

  const vTmp = new THREE.Vector3();
  const nTmp = new THREE.Vector3();
  const nMat = new THREE.Matrix3();

  gltf.nodes.forEach((node, nodeIdx) => {
    if (node.mesh === undefined) return;
    const mesh = gltf.meshes[node.mesh];
    const name = node.extras?.name || mesh.name || `part_${nodeIdx}`;
    const meta = metaByName.get(name) || node.extras || {};
    const layer = meta.layer || 'unknown';
    if (layer !== 'superficial muscles' && layer !== 'skeleton') return;

    const wm = worldMats.get(nodeIdx);
    nMat.getNormalMatrix(wm);

    const pr = mesh.primitives[0];
    const posRaw = readAccessor(gltf, bin, pr.attributes.POSITION);
    const nrmRaw = pr.attributes.NORMAL !== undefined ? readAccessor(gltf, bin, pr.attributes.NORMAL) : null;
    const idxRaw = pr.indices !== undefined ? readAccessor(gltf, bin, pr.indices) : null;

    const vCount = posRaw.length / 3;
    const pos = new Float32Array(posRaw.length);
    const nrm = new Float32Array(posRaw.length);
    let cx = 0, cy = 0, cz = 0;

    for (let i = 0; i < vCount; i++) {
      vTmp.set(posRaw[i * 3], posRaw[i * 3 + 1], posRaw[i * 3 + 2]).applyMatrix4(wm);
      pos[i * 3] = vTmp.x; pos[i * 3 + 1] = vTmp.y; pos[i * 3 + 2] = vTmp.z;
      cx += vTmp.x; cy += vTmp.y; cz += vTmp.z;
      if (nrmRaw) {
        nTmp.set(nrmRaw[i * 3], nrmRaw[i * 3 + 1], nrmRaw[i * 3 + 2]).applyMatrix3(nMat).normalize();
        nrm[i * 3] = nTmp.x; nrm[i * 3 + 1] = nTmp.y; nrm[i * 3 + 2] = nTmp.z;
      }
    }
    cx /= Math.max(1, vCount); cy /= Math.max(1, vCount); cz /= Math.max(1, vCount);

    const isBone = layer === 'skeleton';
    const style = getMuscleStyleInfo(name, isBone);
    if (!groupIdMap.has(style.groupKey)) {
      groupIdMap.set(style.groupKey, nextGroupId++);
    }
    const groupId = groupIdMap.get(style.groupKey);
    const region = classifyEcorcheRegion(name, meta.side || 'midline', cx, cy);
    const pca = computePCA1(pos);

    const indices = idxRaw
      ? Uint32Array.from(idxRaw)
      : Uint32Array.from({ length: vCount }, (_, k) => k);

    const entry = {
      name,
      layer,
      region,
      isBone,
      isSurfaceBone: isBone && isSurfaceBoneForTextureBake(name),
      style,
      groupId,
      pos,
      nrm,
      indices,
      pca,
      center: [cx, cy, cz],
    };
    if (isBone) skeletonMeshes.push(entry);
    else muscleMeshes.push(entry);
  });

  console.log(`Loaded Ecorche: ${muscleMeshes.length} superficial muscles, ${skeletonMeshes.length} bones`);
  return { muscleMeshes, skeletonMeshes };
}

// -----------------------------------------------------------------------------
// 5. Spatial Hash for Ultra-Fast Region-Constrained Nearest-Muscle Lookup
// -----------------------------------------------------------------------------
function buildSpatialSamples(muscleMeshes, skeletonMeshes) {
  const samples = [];
  const addMeshSamples = (list, distPenalty) => {
    for (const m of list) {
      const nVerts = m.pos.length / 3;
      const step = nVerts > 1200 ? 2 : 1;
      const [vx, vy, vz] = m.pca.dir;
      const [mx, my, mz] = m.pca.mean;
      const span = Math.max(0.02, m.pca.maxProj - m.pca.minProj);

      for (let i = 0; i < nVerts; i += step) {
        const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2];
        const proj = (x - mx) * vx + (y - my) * vy + (z - mz) * vz;
        const t = (proj - m.pca.minProj) / span; // 0..1 along muscle length
        samples.push({
          x, y, z,
          nx: m.nrm[i * 3], ny: m.nrm[i * 3 + 1], nz: m.nrm[i * 3 + 2],
          region: m.region,
          groupId: m.groupId,
          color: m.style.color,
          redColor: m.style.redColor,
          isTendonOrBone: m.style.isTendonOrBone,
          dir: m.pca.dir,
          tAlong: t,
          penalty: distPenalty,
        });
      }
    }
  };

  addMeshSamples(muscleMeshes, 0);
  addMeshSamples(skeletonMeshes.filter((s) => s.isSurfaceBone), 0.0025);

  const CELL = 0.04;
  const grid = new Map();
  const keyOf = (ix, iy, iz) => `${ix},${iy},${iz}`;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const ix = Math.floor(s.x / CELL), iy = Math.floor(s.y / CELL), iz = Math.floor(s.z / CELL);
    const k = keyOf(ix, iy, iz);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }

  console.log(`Built spatial lookup with ${samples.length} anatomical surface samples`);

  function query(x, y, z, region) {
    const ix = Math.floor(x / CELL), iy = Math.floor(y / CELL), iz = Math.floor(z / CELL);
    let bestIdx = -1;
    let bestScore = Infinity;

    for (let rad = 1; rad <= 3; rad++) {
      for (let dx = -rad; dx <= rad; dx++) {
        for (let dy = -rad; dy <= rad; dy++) {
          for (let dz = -rad; dz <= rad; dz++) {
            if (rad > 1 && Math.abs(dx) < rad && Math.abs(dy) < rad && Math.abs(dz) < rad) continue;
            const list = grid.get(keyOf(ix + dx, iy + dy, iz + dz));
            if (!list) continue;
            for (let j = 0; j < list.length; j++) {
              const s = samples[list[j]];
              // Region constraint prevents arm/torso or inner-thigh cross-bleeding
              if (region && s.region !== region) {
                if (!((region === 'head' && s.region === 'torso') || (region === 'torso' && s.region === 'head'))) {
                  continue;
                }
              }
              const d = Math.hypot(s.x - x, s.y - y, s.z - z) + s.penalty;
              if (d < bestScore) {
                bestScore = d;
                bestIdx = list[j];
              }
            }
          }
        }
      }
      if (bestIdx >= 0 && bestScore < rad * CELL) break;
    }

    // Fallback without region constraint if isolated point
    if (bestIdx < 0) {
      for (let i = 0; i < samples.length; i += 4) {
        const s = samples[i];
        const d = Math.hypot(s.x - x, s.y - y, s.z - z) + s.penalty;
        if (d < bestScore) {
          bestScore = d;
          bestIdx = i;
        }
      }
    }
    return samples[bestIdx];
  }

  return { query };
}

// -----------------------------------------------------------------------------
// 6. Universal Pose Calibration & CPU Skinning for Target GLBs
// -----------------------------------------------------------------------------
function boneNameToRegion(boneName) {
  const n = boneName.toLowerCase();
  if (/head|neck/.test(n)) return 'head';
  if (/clavicle_l|upperarm_l|lowerarm_l|hand_l|thumb.*_l|index.*_l|middle.*_l|ring.*_l|pinky.*_l/.test(n)) return 'leftArm';
  if (/clavicle_r|upperarm_r|lowerarm_r|hand_r|thumb.*_r|index.*_r|middle.*_r|ring.*_r|pinky.*_r/.test(n)) return 'rightArm';
  if (/thigh_l|calf_l|foot_l|ball_l/.test(n)) return 'leftLeg';
  if (/thigh_r|calf_r|foot_r|ball_r/.test(n)) return 'rightLeg';
  return 'torso';
}

function quatFromYAndXHint(yHint, xHint) {
  const y = yHint.clone().normalize();
  let z = new THREE.Vector3().crossVectors(xHint, y);
  if (z.lengthSq() < 1e-6) z = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, 1), y);
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

function poseSkeletonToEcorcheStand(gltf, bin, armOutDeg, elbowBendDeg, legInDeg) {
  const nodes = gltf.nodes;
  const skin = gltf.skins[0];
  const joints = skin.joints;
  const invMatsRaw = readAccessor(gltf, bin, skin.inverseBindMatrices);
  const { worldMats, parentOf } = buildNodeWorldMatrices(gltf);

  const jointIdxByName = new Map();
  joints.forEach((nIdx, jIdx) => {
    jointIdxByName.set(nodes[nIdx].name.toLowerCase(), jIdx);
  });

  const getBindWorld = (jIdx) => worldMats.get(joints[jIdx]).clone();
  const getBindPos = (jIdx) => new THREE.Vector3().setFromMatrixPosition(getBindWorld(jIdx));
  const getBindQuat = (jIdx) => new THREE.Quaternion().setFromRotationMatrix(getBindWorld(jIdx));

  // Build aligned world matrices using the exact same calibration logic as humanoidRig.ts
  const alignedWorld = joints.map((_, jIdx) => getBindWorld(jIdx));
  const localOverrides = new Map(); // jIdx -> THREE.Quaternion (desired world rot in aligned stand pose)

  const deg = (d) => (d * Math.PI) / 180;
  const alignArm = (uName, lName, hName, sideSign) => {
    const uJ = jointIdxByName.get(uName), lJ = jointIdxByName.get(lName), hJ = jointIdxByName.get(hName);
    if (uJ === undefined || lJ === undefined || hJ === undefined) return;
    const uPos = getBindPos(uJ), lPos = getBindPos(lJ), hPos = getBindPos(hJ);
    const uDir = lPos.clone().sub(uPos).normalize();
    const lDir = hPos.clone().sub(lPos).normalize();
    const cross = new THREE.Vector3().crossVectors(uDir, lDir);
    const hingeX = cross.length() > 0.12
      ? cross.normalize().negate()
      : new THREE.Vector3(1, 0, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), uDir));

    const bindSpaceU = quatFromYAndXHint(uDir.clone().negate(), hingeX);
    const bindSpaceL = quatFromYAndXHint(lDir.clone().negate(), hingeX);
    const offsetU = bindSpaceU.clone().invert().multiply(getBindQuat(uJ));
    const offsetL = bindSpaceL.clone().invert().multiply(getBindQuat(lJ));
    const offsetH = bindSpaceL.clone().invert().multiply(getBindQuat(hJ));

    // Target stand pose matching ecorche: slight outward arm drape (13 deg) + subtle elbow bend
    const qUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(-2), 0, deg(sideSign * armOutDeg), 'XYZ'));
    const qLower = qUpper.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(-elbowBendDeg), 0, 0, 'XYZ')));
    localOverrides.set(uJ, qUpper.clone().multiply(offsetU));
    localOverrides.set(lJ, qLower.clone().multiply(offsetL));
    localOverrides.set(hJ, qLower.clone().multiply(offsetH));
  };

  const alignLeg = (uName, lName, fName, sideSign) => {
    const uJ = jointIdxByName.get(uName), lJ = jointIdxByName.get(lName), fJ = jointIdxByName.get(fName);
    if (uJ === undefined || lJ === undefined || fJ === undefined) return;
    const uDir = getBindPos(lJ).sub(getBindPos(uJ)).normalize();
    const lDir = getBindPos(fJ).sub(getBindPos(lJ)).normalize();
    const bindSpaceU = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), uDir);
    const bindSpaceL = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), lDir);
    const offsetU = bindSpaceU.clone().invert().multiply(getBindQuat(uJ));
    const offsetL = bindSpaceL.clone().invert().multiply(getBindQuat(lJ));

    const qUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, deg(-sideSign * legInDeg), 'XYZ'));
    localOverrides.set(uJ, qUpper.clone().multiply(offsetU));
    localOverrides.set(lJ, qUpper.clone().multiply(offsetL));
  };

  alignArm('upperarm_l', 'lowerarm_l', 'hand_l', 1);
  alignArm('upperarm_r', 'lowerarm_r', 'hand_r', -1);
  alignLeg('thigh_l', 'calf_l', 'foot_l', 1);
  alignLeg('thigh_r', 'calf_r', 'foot_r', -1);

  // Propagate hierarchy top-down keeping original local translations & relative finger transforms
  const nodeToJoint = new Map();
  joints.forEach((nIdx, jIdx) => nodeToJoint.set(nIdx, jIdx));

  const solvedWorldByNode = new Map();
  const solveNode = (nIdx) => {
    if (solvedWorldByNode.has(nIdx)) return solvedWorldByNode.get(nIdx);
    const n = nodes[nIdx];
    const pNode = parentOf.get(nIdx);
    const pWorld = pNode !== undefined ? solveNode(pNode) : new THREE.Matrix4();

    const jIdx = nodeToJoint.get(nIdx);
    const bindW = worldMats.get(nIdx);
    const bindP = pNode !== undefined ? worldMats.get(pNode) : new THREE.Matrix4();
    const bindLocal = bindP.clone().invert().multiply(bindW);

    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    bindLocal.decompose(pos, quat, scl);

    if (jIdx !== undefined && localOverrides.has(jIdx)) {
      const targetWorldQ = localOverrides.get(jIdx);
      const pWorldQ = new THREE.Quaternion().setFromRotationMatrix(pWorld);
      quat.copy(pWorldQ.invert().multiply(targetWorldQ).normalize());
    }

    const curLocal = new THREE.Matrix4().compose(pos, quat, scl);
    const curWorld = pWorld.clone().multiply(curLocal);
    solvedWorldByNode.set(nIdx, curWorld);
    if (jIdx !== undefined) alignedWorld[jIdx] = curWorld;
    return curWorld;
  };
  joints.forEach((nIdx) => solveNode(nIdx));

  // Compute skin matrices: alignedWorld[j] * invBind[j]
  const skinMats = joints.map((_, jIdx) => {
    const inv = new THREE.Matrix4().fromArray(invMatsRaw, jIdx * 16);
    return alignedWorld[jIdx].clone().multiply(inv);
  });

  // Also return bone local transforms for writing ecorche-rigged.glb
  return { joints, nodes, parentOf, alignedWorld, skinMats, jointIdxByName };
}

function skinMeshToPose(gltf, bin, meshIdx, skinData) {
  const pr = gltf.meshes[meshIdx].primitives[0];
  const posRaw = readAccessor(gltf, bin, pr.attributes.POSITION);
  const nrmRaw = readAccessor(gltf, bin, pr.attributes.NORMAL);
  const uvRaw = pr.attributes.TEXCOORD_0 !== undefined ? readAccessor(gltf, bin, pr.attributes.TEXCOORD_0) : null;
  const jntRaw = readAccessor(gltf, bin, pr.attributes.JOINTS_0);
  const wgtRaw = readAccessor(gltf, bin, pr.attributes.WEIGHTS_0);
  const idxRaw = Uint32Array.from(readAccessor(gltf, bin, pr.indices));

  const nVerts = posRaw.length / 3;
  const pos = new Float32Array(nVerts * 3);
  const nrm = new Float32Array(nVerts * 3);
  const regions = new Array(nVerts);

  const v = new THREE.Vector3();
  const vAcc = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nAcc = new THREE.Vector3();
  const nMat = new THREE.Matrix3();
  const { joints, nodes, skinMats } = skinData;

  for (let i = 0; i < nVerts; i++) {
    v.set(posRaw[i * 3], posRaw[i * 3 + 1], posRaw[i * 3 + 2]);
    n.set(nrmRaw[i * 3], nrmRaw[i * 3 + 1], nrmRaw[i * 3 + 2]);
    vAcc.set(0, 0, 0);
    nAcc.set(0, 0, 0);

    let maxW = -1;
    let maxJ = 0;
    for (let k = 0; k < 4; k++) {
      const w = wgtRaw[i * 4 + k];
      if (w <= 0) continue;
      const j = Math.round(jntRaw[i * 4 + k]);
      if (w > maxW) {
        maxW = w;
        maxJ = j;
      }
      const sm = skinMats[j];
      vAcc.addScaledVector(v.clone().applyMatrix4(sm), w);
      nMat.setFromMatrix4(sm);
      nAcc.addScaledVector(n.clone().applyMatrix3(nMat), w);
    }
    pos[i * 3] = vAcc.x; pos[i * 3 + 1] = vAcc.y; pos[i * 3 + 2] = vAcc.z;
    nAcc.normalize();
    nrm[i * 3] = nAcc.x; nrm[i * 3 + 1] = nAcc.y; nrm[i * 3 + 2] = nAcc.z;
    const boneName = nodes[joints[maxJ]].name || '';
    regions[i] = boneNameToRegion(boneName);
  }

  return { pos, nrm, uv: uvRaw, jnt: jntRaw, wgt: wgtRaw, idx: idxRaw, regions };
}

function fitTargetPointsToEcorche(skinned, ecorcheTargetHeight = 1.714) {
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < skinned.pos.length; i += 3) {
    if (skinned.pos[i + 1] < minY) minY = skinned.pos[i + 1];
    if (skinned.pos[i + 1] > maxY) maxY = skinned.pos[i + 1];
  }
  const scale = ecorcheTargetHeight / Math.max(0.5, maxY - minY);
  const out = new Float32Array(skinned.pos.length);
  for (let i = 0; i < skinned.pos.length; i += 3) {
    out[i] = skinned.pos[i] * scale;
    out[i + 1] = (skinned.pos[i + 1] - minY) * scale;
    out[i + 2] = skinned.pos[i + 2] * scale;
  }
  return { alignedPos: out, scale, minY };
}

// -----------------------------------------------------------------------------
// 7. Bake High-Resolution Anatomy Textures (Color, Red, Normal) for human-realistic.glb
// -----------------------------------------------------------------------------
function computeMuscleShade(sample, x, y, z, nx, ny, nz, isRedMode) {
  const [vx, vy, vz] = sample.dir;
  const baseCol = isRedMode ? sample.redColor : sample.color;

  // White tendon/aponeurosis fade at muscle origin/insertion ends (12%)
  let tendonW = 0;
  if (!sample.isTendonOrBone) {
    const endDist = Math.min(sample.tAlong, 1 - sample.tAlong);
    if (endDist < 0.13) {
      tendonW = Math.pow(1 - endDist / 0.13, 1.5) * 0.88;
    }
  }

  // Orthogonal direction across muscle fibers (for striated fiber lines)
  let cx = vy * nz - vz * ny;
  let cy = vz * nx - vx * nz;
  let cz = vx * ny - vy * nx;
  const cLen = Math.hypot(cx, cy, cz);
  if (cLen > 1e-4) {
    cx /= cLen; cy /= cLen; cz /= cLen;
  }
  const phase = x * cx + y * cy + z * cz;
  const fiberWave =
    Math.sin(phase * 420) * 0.55 +
    Math.sin(phase * 890 + 1.3) * 0.3 +
    Math.sin((x * vx + y * vy + z * vz) * 90) * 0.15;

  const fiberGain = sample.isTendonOrBone ? 1 + fiberWave * 0.03 : 1 + fiberWave * 0.11;

  const r = Math.max(0, Math.min(255, Math.round((baseCol[0] * (1 - tendonW) + TENDON_WHITE[0] * tendonW) * fiberGain)));
  const g = Math.max(0, Math.min(255, Math.round((baseCol[1] * (1 - tendonW) + TENDON_WHITE[1] * tendonW) * fiberGain)));
  const b = Math.max(0, Math.min(255, Math.round((baseCol[2] * (1 - tendonW) + TENDON_WHITE[2] * tendonW) * fiberGain)));
  return { r, g, b, fiberWave, tendonW };
}

function bakeRealisticTextures(realisticGltf, realisticBin, realisticSkinned, realisticAlignedPos, spatial) {
  const SIZE = 1024;
  const colorRgb = new Uint8Array(SIZE * SIZE * 3);
  const redRgb = new Uint8Array(SIZE * SIZE * 3);
  const normalRgb = new Uint8Array(SIZE * SIZE * 3);
  const groupGrid = new Int32Array(SIZE * SIZE);
  const heightGrid = new Float32Array(SIZE * SIZE);
  const maskGrid = new Uint8Array(SIZE * SIZE);

  // Fill background with soft neutral anatomy cream
  for (let i = 0; i < SIZE * SIZE; i++) {
    colorRgb[i * 3] = 228; colorRgb[i * 3 + 1] = 222; colorRgb[i * 3 + 2] = 212;
    redRgb[i * 3] = 215; redRgb[i * 3 + 1] = 205; redRgb[i * 3 + 2] = 196;
    normalRgb[i * 3] = 128; normalRgb[i * 3 + 1] = 128; normalRgb[i * 3 + 2] = 255;
  }

  const { uv, idx, nrm, regions } = realisticSkinned;
  const pos = realisticAlignedPos;
  const nTris = idx.length / 3;
  const regionPriority = { leftArm: 3, rightArm: 3, leftLeg: 2, rightLeg: 2, head: 2, torso: 1 };

  console.log(`Rasterizing ${nTris} triangles into ${SIZE}x${SIZE} UV space...`);

  for (let t = 0; t < nTris; t++) {
    const i0 = idx[t * 3], i1 = idx[t * 3 + 1], i2 = idx[t * 3 + 2];
    const u0 = uv[i0 * 2] * SIZE, v0 = uv[i0 * 2 + 1] * SIZE;
    const u1 = uv[i1 * 2] * SIZE, v1 = uv[i1 * 2 + 1] * SIZE;
    const u2 = uv[i2 * 2] * SIZE, v2 = uv[i2 * 2 + 1] * SIZE;

    const area = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
    if (Math.abs(area) < 1e-4) continue;

    const minX = Math.max(0, Math.floor(Math.min(u0, u1, u2)) - 1);
    const maxX = Math.min(SIZE - 1, Math.ceil(Math.max(u0, u1, u2)) + 1);
    const minY = Math.max(0, Math.floor(Math.min(v0, v1, v2)) - 1);
    const maxY = Math.min(SIZE - 1, Math.ceil(Math.max(v0, v1, v2)) + 1);

    // Choose region of triangle
    const r0 = regions[i0], r1 = regions[i1], r2 = regions[i2];
    const triRegion =
      r0 === r1 || r0 === r2 ? r0 : r1 === r2 ? r1 : regionPriority[r0] >= regionPriority[r1] ? r0 : r1;

    for (let py = minY; py <= maxY; py++) {
      const cy = py + 0.5;
      for (let px = minX; px <= maxX; px++) {
        const cx = px + 0.5;
        let w0 = ((u1 - cx) * (v2 - cy) - (u2 - cx) * (v1 - cy)) / area;
        let w1 = ((u2 - cx) * (v0 - cy) - (u0 - cx) * (v2 - cy)) / area;
        let w2 = 1 - w0 - w1;
        if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
        w0 = Math.max(0, w0); w1 = Math.max(0, w1); w2 = Math.max(0, w2);
        const wSum = w0 + w1 + w2 || 1;
        w0 /= wSum; w1 /= wSum; w2 /= wSum;

        const x = pos[i0 * 3] * w0 + pos[i1 * 3] * w1 + pos[i2 * 3] * w2;
        const y = pos[i0 * 3 + 1] * w0 + pos[i1 * 3 + 1] * w1 + pos[i2 * 3 + 1] * w2;
        const z = pos[i0 * 3 + 2] * w0 + pos[i1 * 3 + 2] * w1 + pos[i2 * 3 + 2] * w2;
        const nx = nrm[i0 * 3] * w0 + nrm[i1 * 3] * w1 + nrm[i2 * 3] * w2;
        const ny = nrm[i0 * 3 + 1] * w0 + nrm[i1 * 3 + 1] * w1 + nrm[i2 * 3 + 1] * w2;
        const nz = nrm[i0 * 3 + 2] * w0 + nrm[i1 * 3 + 2] * w1 + nrm[i2 * 3 + 2] * w2;

        const sample = spatial.query(x, y, z, triRegion);
        const pIdx = py * SIZE + px;
        maskGrid[pIdx] = 1;
        groupGrid[pIdx] = sample.groupId;

        const cSh = computeMuscleShade(sample, x, y, z, nx, ny, nz, false);
        const rSh = computeMuscleShade(sample, x, y, z, nx, ny, nz, true);

        // Enhance abdominal six-pack tendinous intersections & linea alba crispness on front torso
        let aoBoost = 1.0;
        let extraHeight = cSh.fiberWave * 0.14;
        if (triRegion === 'torso' && z > 0.05 && Math.abs(x) < 0.068 && y > 0.90 && y < 1.24) {
          // Linea alba center band
          if (Math.abs(x) < 0.0085) {
            colorRgb[pIdx * 3] = 235; colorRgb[pIdx * 3 + 1] = 230; colorRgb[pIdx * 3 + 2] = 219;
            redRgb[pIdx * 3] = 235; redRgb[pIdx * 3 + 1] = 230; redRgb[pIdx * 3 + 2] = 219;
            extraHeight = -0.35;
          } else {
            // Horizontal tendinous bands across rectus abdominis
            const bands = [1.185, 1.115, 1.035];
            let nearBand = false;
            for (const by of bands) {
              if (Math.abs(y - by) < 0.007) { nearBand = true; break; }
            }
            if (nearBand && !sample.isTendonOrBone) {
              colorRgb[pIdx * 3] = Math.round(cSh.r * 0.4 + 235 * 0.6);
              colorRgb[pIdx * 3 + 1] = Math.round(cSh.g * 0.4 + 230 * 0.6);
              colorRgb[pIdx * 3 + 2] = Math.round(cSh.b * 0.4 + 219 * 0.6);
              redRgb[pIdx * 3] = Math.round(rSh.r * 0.4 + 235 * 0.6);
              redRgb[pIdx * 3 + 1] = Math.round(rSh.g * 0.4 + 230 * 0.6);
              redRgb[pIdx * 3 + 2] = Math.round(rSh.b * 0.4 + 219 * 0.6);
              extraHeight = -0.28;
            } else {
              colorRgb[pIdx * 3] = cSh.r; colorRgb[pIdx * 3 + 1] = cSh.g; colorRgb[pIdx * 3 + 2] = cSh.b;
              redRgb[pIdx * 3] = rSh.r; redRgb[pIdx * 3 + 1] = rSh.g; redRgb[pIdx * 3 + 2] = rSh.b;
            }
          }
        } else {
          colorRgb[pIdx * 3] = Math.round(cSh.r * aoBoost);
          colorRgb[pIdx * 3 + 1] = Math.round(cSh.g * aoBoost);
          colorRgb[pIdx * 3 + 2] = Math.round(cSh.b * aoBoost);
          redRgb[pIdx * 3] = Math.round(rSh.r * aoBoost);
          redRgb[pIdx * 3 + 1] = Math.round(rSh.g * aoBoost);
          redRgb[pIdx * 3 + 2] = Math.round(rSh.b * aoBoost);
        }

        heightGrid[pIdx] = (sample.isTendonOrBone ? 0.15 : 0.65) + extraHeight;
      }
    }
  }

  // Muscle boundary detection: darken boundary groove AO & sculpt puffed belly height map
  const distToEdge = new Float32Array(SIZE * SIZE).fill(5);
  for (let y = 1; y < SIZE - 1; y++) {
    for (let x = 1; x < SIZE - 1; x++) {
      const p = y * SIZE + x;
      if (!maskGrid[p]) continue;
      const g = groupGrid[p];
      if (
        (maskGrid[p - 1] && groupGrid[p - 1] !== g) ||
        (maskGrid[p + 1] && groupGrid[p + 1] !== g) ||
        (maskGrid[p - SIZE] && groupGrid[p - SIZE] !== g) ||
        (maskGrid[p + SIZE] && groupGrid[p + SIZE] !== g)
      ) {
        distToEdge[p] = 0;
      }
    }
  }

  // 4-pass chamfer distance propagation
  for (let pass = 0; pass < 4; pass++) {
    for (let y = 1; y < SIZE - 1; y++) {
      for (let x = 1; x < SIZE - 1; x++) {
        const p = y * SIZE + x;
        if (!maskGrid[p]) continue;
        const m = Math.min(distToEdge[p - 1], distToEdge[p + 1], distToEdge[p - SIZE], distToEdge[p + SIZE]) + 1;
        if (m < distToEdge[p]) distToEdge[p] = m;
      }
    }
  }

  for (let i = 0; i < SIZE * SIZE; i++) {
    if (!maskGrid[i]) continue;
    const d = distToEdge[i];
    if (d < 4) {
      const puff = Math.sqrt(Math.max(0, d / 4));
      heightGrid[i] *= 0.25 + 0.75 * puff;
      const grooveAo = 0.74 + 0.26 * (d / 4);
      colorRgb[i * 3] = Math.round(colorRgb[i * 3] * grooveAo);
      colorRgb[i * 3 + 1] = Math.round(colorRgb[i * 3 + 1] * grooveAo);
      colorRgb[i * 3 + 2] = Math.round(colorRgb[i * 3 + 2] * grooveAo);
      redRgb[i * 3] = Math.round(redRgb[i * 3] * grooveAo);
      redRgb[i * 3 + 1] = Math.round(redRgb[i * 3 + 1] * grooveAo);
      redRgb[i * 3 + 2] = Math.round(redRgb[i * 3 + 2] * grooveAo);
    }
  }

  // Sobel normal map from sculpted height map
  const strength = 2.6;
  for (let y = 1; y < SIZE - 1; y++) {
    for (let x = 1; x < SIZE - 1; x++) {
      const p = y * SIZE + x;
      if (!maskGrid[p]) continue;
      const hL = heightGrid[p - 1], hR = heightGrid[p + 1];
      const hU = heightGrid[p - SIZE], hD = heightGrid[p + SIZE];
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const len = Math.hypot(dx, dy, 1);
      normalRgb[p * 3] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      normalRgb[p * 3 + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      normalRgb[p * 3 + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
    }
  }

  // 6px UV island dilation to eliminate UV seam artifacts
  for (let step = 0; step < 6; step++) {
    const nextMask = Uint8Array.from(maskGrid);
    const nextColor = Uint8Array.from(colorRgb);
    const nextRed = Uint8Array.from(redRgb);
    const nextNormal = Uint8Array.from(normalRgb);
    for (let y = 1; y < SIZE - 1; y++) {
      for (let x = 1; x < SIZE - 1; x++) {
        const p = y * SIZE + x;
        if (maskGrid[p]) continue;
        const nb = [p - 1, p + 1, p - SIZE, p + SIZE].find((q) => maskGrid[q]);
        if (nb === undefined) continue;
        nextMask[p] = 1;
        nextColor[p * 3] = colorRgb[nb * 3];
        nextColor[p * 3 + 1] = colorRgb[nb * 3 + 1];
        nextColor[p * 3 + 2] = colorRgb[nb * 3 + 2];
        nextRed[p * 3] = redRgb[nb * 3];
        nextRed[p * 3 + 1] = redRgb[nb * 3 + 1];
        nextRed[p * 3 + 2] = redRgb[nb * 3 + 2];
        nextNormal[p * 3] = normalRgb[nb * 3];
        nextNormal[p * 3 + 1] = normalRgb[nb * 3 + 1];
        nextNormal[p * 3 + 2] = normalRgb[nb * 3 + 2];
      }
    }
    maskGrid.set(nextMask);
    colorRgb.set(nextColor);
    redRgb.set(nextRed);
    normalRgb.set(nextNormal);
  }

  writeRgbPng(path.join(TEX_DIR, 'anatomy-color.png'), SIZE, SIZE, colorRgb);
  writeRgbPng(path.join(TEX_DIR, 'anatomy-red.png'), SIZE, SIZE, redRgb);
  writeRgbPng(path.join(TEX_DIR, 'anatomy-normal.png'), SIZE, SIZE, normalRgb);
  console.log('Wrote 1024x1024 anatomy PNG textures to public/textures/');
}

// -----------------------------------------------------------------------------
// 8. Bake Vertex Anatomy Colors for Mannequin Male & Female
// -----------------------------------------------------------------------------
function bakeMannequinVertexAnatomy(glbPath, outPath, spatial) {
  const { gltf, bin } = parseGlb(glbPath);
  // T-pose mannequins: rotate arms down 77 degrees into standing pose
  const skinData = poseSkeletonToEcorcheStand(gltf, bin, 13, 6, 0);
  const skinned = skinMeshToPose(gltf, bin, 0, skinData);
  const { alignedPos } = fitTargetPointsToEcorche(skinned, 1.714);

  const nVerts = skinned.pos.length / 3;
  const colorBytes = new Uint8Array(nVerts * 3);
  const redBytes = new Uint8Array(nVerts * 3);

  for (let i = 0; i < nVerts; i++) {
    const x = alignedPos[i * 3], y = alignedPos[i * 3 + 1], z = alignedPos[i * 3 + 2];
    const nx = skinned.nrm[i * 3], ny = skinned.nrm[i * 3 + 1], nz = skinned.nrm[i * 3 + 2];
    const sample = spatial.query(x, y, z, skinned.regions[i]);
    const cSh = computeMuscleShade(sample, x, y, z, nx, ny, nz, false);
    const rSh = computeMuscleShade(sample, x, y, z, nx, ny, nz, true);
    colorBytes[i * 3] = cSh.r; colorBytes[i * 3 + 1] = cSh.g; colorBytes[i * 3 + 2] = cSh.b;
    redBytes[i * 3] = rSh.r; redBytes[i * 3 + 1] = rSh.g; redBytes[i * 3 + 2] = rSh.b;
  }

  // Binary format: [uint32 nVerts][nVerts*3 colorBytes][nVerts*3 redBytes]
  const out = Buffer.alloc(4 + nVerts * 6);
  out.writeUInt32LE(nVerts, 0);
  Buffer.from(colorBytes).copy(out, 4);
  Buffer.from(redBytes).copy(out, 4 + nVerts * 3);
  fs.writeFileSync(outPath, out);
  console.log(`Wrote mannequin anatomy vertex colors (${nVerts} verts) -> ${outPath}`);
}

// -----------------------------------------------------------------------------
// 9. Build Decimated & Rigged 3D Ecorche GLB (ecorche-rigged.glb)
// -----------------------------------------------------------------------------
function decimateMeshVoxel(entry, voxelSize) {
  const { pos, indices, style, pca } = entry;
  const nVerts = pos.length / 3;
  const [vx, vy, vz] = pca.dir;
  const [mx, my, mz] = pca.mean;
  const span = Math.max(0.02, pca.maxProj - pca.minProj);

  const cellMap = new Map();
  const remap = new Int32Array(nVerts);
  const accPos = [];
  const accCounts = [];

  for (let i = 0; i < nVerts; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const gx = Math.round(x / voxelSize);
    const gy = Math.round(y / voxelSize);
    const gz = Math.round(z / voxelSize);
    const key = `${gx},${gy},${gz}`;
    let outIdx = cellMap.get(key);
    if (outIdx === undefined) {
      outIdx = accCounts.length;
      cellMap.set(key, outIdx);
      accPos.push(x, y, z);
      accCounts.push(1);
    } else {
      accPos[outIdx * 3] += x;
      accPos[outIdx * 3 + 1] += y;
      accPos[outIdx * 3 + 2] += z;
      accCounts[outIdx]++;
    }
    remap[i] = outIdx;
  }

  const outCount = accCounts.length;
  const outPos = new Float32Array(outCount * 3);
  const outCol = new Uint8Array(outCount * 3);
  for (let i = 0; i < outCount; i++) {
    const c = accCounts[i];
    const x = accPos[i * 3] / c, y = accPos[i * 3 + 1] / c, z = accPos[i * 3 + 2] / c;
    outPos[i * 3] = x; outPos[i * 3 + 1] = y; outPos[i * 3 + 2] = z;

    if (!entry.isBone) {
      let tendonW = 0;
      if (!style.isTendonOrBone) {
        const proj = (x - mx) * vx + (y - my) * vy + (z - mz) * vz;
        const t = (proj - pca.minProj) / span;
        const endDist = Math.min(t, 1 - t);
        if (endDist < 0.13) tendonW = Math.pow(1 - endDist / 0.13, 1.5) * 0.85;
      }
      const wave = Math.sin((x * 1.1 + y * 0.3 + z * 0.9) * 320) * 0.08;
      const gain = style.isTendonOrBone ? 1 : 1 + wave;
      outCol[i * 3] = Math.min(255, Math.max(0, Math.round((style.color[0] * (1 - tendonW) + TENDON_WHITE[0] * tendonW) * gain)));
      outCol[i * 3 + 1] = Math.min(255, Math.max(0, Math.round((style.color[1] * (1 - tendonW) + TENDON_WHITE[1] * tendonW) * gain)));
      outCol[i * 3 + 2] = Math.min(255, Math.max(0, Math.round((style.color[2] * (1 - tendonW) + TENDON_WHITE[2] * tendonW) * gain)));
    }
  }

  const outIdx = [];
  for (let t = 0; t < indices.length; t += 3) {
    const a = remap[indices[t]], b = remap[indices[t + 1]], c = remap[indices[t + 2]];
    if (a !== b && b !== c && a !== c) {
      outIdx.push(a, b, c);
    }
  }

  // Recompute smooth normals
  const outNrm = new Float32Array(outCount * 3);
  for (let t = 0; t < outIdx.length; t += 3) {
    const a = outIdx[t], b = outIdx[t + 1], c = outIdx[t + 2];
    const ax = outPos[a * 3], ay = outPos[a * 3 + 1], az = outPos[a * 3 + 2];
    const abx = outPos[b * 3] - ax, aby = outPos[b * 3 + 1] - ay, abz = outPos[b * 3 + 2] - az;
    const acx = outPos[c * 3] - ax, acy = outPos[c * 3 + 1] - ay, acz = outPos[c * 3 + 2] - az;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    for (const vIdx of [a, b, c]) {
      outNrm[vIdx * 3] += nx; outNrm[vIdx * 3 + 1] += ny; outNrm[vIdx * 3 + 2] += nz;
    }
  }
  for (let i = 0; i < outCount; i++) {
    const nx = outNrm[i * 3], ny = outNrm[i * 3 + 1], nz = outNrm[i * 3 + 2];
    const len = Math.hypot(nx, ny, nz) || 1;
    outNrm[i * 3] = nx / len; outNrm[i * 3 + 1] = ny / len; outNrm[i * 3 + 2] = nz / len;
  }

  return { pos: outPos, nrm: outNrm, col: outCol, idx: outIdx, region: entry.region };
}

function buildRiggedEcorcheGlb(
  muscleMeshes,
  skeletonMeshes,
  realisticGltf,
  realisticSkinData,
  realisticSkinned,
  realisticAlignedPos,
) {
  // Build spatial grid over aligned realistic base mesh vertices for fast k-NN weight transfer
  const SRC_CELL = 0.05;
  const srcGrid = new Map();
  const keyOf = (ix, iy, iz) => `${ix},${iy},${iz}`;
  const nSrc = realisticAlignedPos.length / 3;

  for (let i = 0; i < nSrc; i++) {
    const x = realisticAlignedPos[i * 3], y = realisticAlignedPos[i * 3 + 1], z = realisticAlignedPos[i * 3 + 2];
    const k = keyOf(Math.floor(x / SRC_CELL), Math.floor(y / SRC_CELL), Math.floor(z / SRC_CELL));
    if (!srcGrid.has(k)) srcGrid.set(k, []);
    srcGrid.get(k).push(i);
  }

  function transferSkinWeights(x, y, z, region) {
    const ix = Math.floor(x / SRC_CELL), iy = Math.floor(y / SRC_CELL), iz = Math.floor(z / SRC_CELL);
    const best = [];

    for (let rad = 1; rad <= 4; rad++) {
      for (let dx = -rad; dx <= rad; dx++) {
        for (let dy = -rad; dy <= rad; dy++) {
          for (let dz = -rad; dz <= rad; dz++) {
            const list = srcGrid.get(keyOf(ix + dx, iy + dy, iz + dz));
            if (!list) continue;
            for (let m = 0; m < list.length; m++) {
              const sIdx = list[m];
              if (realisticSkinned.regions[sIdx] !== region) continue;
              const dist = Math.hypot(
                realisticAlignedPos[sIdx * 3] - x,
                realisticAlignedPos[sIdx * 3 + 1] - y,
                realisticAlignedPos[sIdx * 3 + 2] - z,
              );
              best.push({ sIdx, dist });
            }
          }
        }
      }
      if (best.length >= 6) break;
    }

    if (best.length === 0) {
      // Unconstrained fallback
      for (let sIdx = 0; sIdx < nSrc; sIdx += 4) {
        const dist = Math.hypot(
          realisticAlignedPos[sIdx * 3] - x,
          realisticAlignedPos[sIdx * 3 + 1] - y,
          realisticAlignedPos[sIdx * 3 + 2] - z,
        );
        best.push({ sIdx, dist });
      }
    }

    best.sort((a, b) => a.dist - b.dist);
    const top = best.slice(0, 6);
    const jointWeights = new Map();
    for (const item of top) {
      const invD = 1 / (item.dist + 0.004);
      for (let k = 0; k < 4; k++) {
        const w = realisticSkinned.wgt[item.sIdx * 4 + k];
        if (w <= 0) continue;
        const j = Math.round(realisticSkinned.jnt[item.sIdx * 4 + k]);
        jointWeights.set(j, (jointWeights.get(j) || 0) + w * invD);
      }
    }

    const sorted = [...jointWeights.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const jOut = [0, 0, 0, 0];
    const wOut = [0, 0, 0, 0];
    let wSum = 0;
    sorted.forEach(([j, w], idx) => {
      jOut[idx] = j;
      wOut[idx] = w;
      wSum += w;
    });
    if (wSum > 0) {
      for (let k = 0; k < 4; k++) wOut[k] /= wSum;
    } else {
      wOut[0] = 1;
    }
    return { jOut, wOut };
  }

  function mergeLayer(list, voxelSize, includeColor) {
    const parts = list.map((e) => decimateMeshVoxel(e, voxelSize));
    let totalV = 0, totalI = 0;
    for (const p of parts) {
      totalV += p.pos.length / 3;
      totalI += p.idx.length;
    }

    const pos = new Float32Array(totalV * 3);
    const nrm = new Float32Array(totalV * 3);
    const col = includeColor ? new Uint8Array(totalV * 3) : null;
    const jnt = new Uint8Array(totalV * 4);
    const wgt = new Float32Array(totalV * 4);
    const idx = new Uint32Array(totalI);

    let vCursor = 0;
    let iCursor = 0;
    for (const p of parts) {
      const vCount = p.pos.length / 3;
      pos.set(p.pos, vCursor * 3);
      nrm.set(p.nrm, vCursor * 3);
      if (col) col.set(p.col, vCursor * 3);

      for (let i = 0; i < vCount; i++) {
        const gIdx = vCursor + i;
        const { jOut, wOut } = transferSkinWeights(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2], p.region);
        for (let k = 0; k < 4; k++) {
          jnt[gIdx * 4 + k] = jOut[k];
          wgt[gIdx * 4 + k] = wOut[k];
        }
      }

      for (let t = 0; t < p.idx.length; t++) {
        idx[iCursor + t] = vCursor + p.idx[t];
      }
      vCursor += vCount;
      iCursor += p.idx.length;
    }

    let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < totalV; i++) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], pos[i * 3 + k]);
        max[k] = Math.max(max[k], pos[i * 3 + k]);
      }
    }
    return { pos, nrm, col, jnt, wgt, idx, min, max, totalV, totalI };
  }

  console.log('Decimating & rigging superficial muscles...');
  const musclesMerged = mergeLayer(muscleMeshes, 0.0046, true);
  console.log(`ecorche_muscles: ${musclesMerged.totalV} verts, ${musclesMerged.totalI / 3} tris`);

  console.log('Decimating & rigging full skeleton...');
  const skelMerged = mergeLayer(skeletonMeshes, 0.0052, false);
  console.log(`ecorche_skeleton: ${skelMerged.totalV} verts, ${skelMerged.totalI / 3} tris`);

  // Build skeleton nodes matching aligned realistic bind pose & scaling to ecorche height
  const { joints, nodes: rNodes, parentOf: rParentOf, alignedWorld } = realisticSkinData;
  const rMinY = Math.min(...[...Array(alignedWorld.length)].map((_, i) => new THREE.Vector3().setFromMatrixPosition(alignedWorld[i]).y));
  const scaleFactor = 1.714 / 1.659;

  // Map joint node indices 0..joints.length-1 directly in new glTF
  const oldToNewNode = new Map();
  joints.forEach((oldIdx, newIdx) => oldToNewNode.set(oldIdx, newIdx));

  const scaledAlignedWorld = alignedWorld.map((wm) => {
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    wm.decompose(pos, quat, scl);
    pos.multiplyScalar(scaleFactor);
    return new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1));
  });

  const gltfNodes = joints.map((oldIdx, newIdx) => {
    const orig = rNodes[oldIdx];
    const pOld = rParentOf.get(oldIdx);
    const pNew = pOld !== undefined ? oldToNewNode.get(pOld) : undefined;
    const pMat = pNew !== undefined ? scaledAlignedWorld[pNew] : new THREE.Matrix4();
    const localMat = pMat.clone().invert().multiply(scaledAlignedWorld[newIdx]);

    const t = new THREE.Vector3();
    const r = new THREE.Quaternion();
    const s = new THREE.Vector3();
    localMat.decompose(t, r, s);

    const children = (orig.children || [])
      .map((c) => oldToNewNode.get(c))
      .filter((c) => c !== undefined);

    return {
      name: orig.name,
      translation: [t.x, t.y, t.z],
      rotation: [r.x, r.y, r.z, r.w],
      ...(children.length > 0 ? { children } : {}),
    };
  });

  const invBindMats = new Float32Array(joints.length * 16);
  scaledAlignedWorld.forEach((wm, i) => {
    wm.clone().invert().toArray(invBindMats, i * 16);
  });

  const musNodeIdx = gltfNodes.length;
  gltfNodes.push({ name: 'ecorche_muscles', mesh: 0, skin: 0 });
  const skelNodeIdx = gltfNodes.length;
  gltfNodes.push({ name: 'ecorche_skeleton', mesh: 1, skin: 0 });

  const rootJointIdx = 0; // Root bone
  const bufferViews = [];
  const accessors = [];
  const binChunks = [];
  let binOffset = 0;

  const pushBuffer = (typedArr, target) => {
    const raw = Buffer.from(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
    const pad = (4 - (raw.byteLength % 4)) % 4;
    const bvIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: binOffset,
      byteLength: raw.byteLength,
      ...(target ? { target } : {}),
    });
    binChunks.push(raw);
    if (pad > 0) binChunks.push(Buffer.alloc(pad));
    binOffset += raw.byteLength + pad;
    return bvIdx;
  };

  const addAcc = (bvIdx, componentType, count, type, extra = {}) => {
    const idx = accessors.length;
    accessors.push({ bufferView: bvIdx, componentType, count, type, ...extra });
    return idx;
  };

  const addMeshToGltf = (m, includeColor) => {
    const posAcc = addAcc(pushBuffer(m.pos, 34962), 5126, m.totalV, 'VEC3', { min: m.min, max: m.max });
    const nrmAcc = addAcc(pushBuffer(m.nrm, 34962), 5126, m.totalV, 'VEC3');
    const jntAcc = addAcc(pushBuffer(m.jnt, 34962), 5121, m.totalV, 'VEC4');
    const wgtAcc = addAcc(pushBuffer(m.wgt, 34962), 5126, m.totalV, 'VEC4');
    const idxAcc = addAcc(pushBuffer(m.idx, 34963), 5125, m.totalI, 'SCALAR');
    const attrs = { POSITION: posAcc, NORMAL: nrmAcc, JOINTS_0: jntAcc, WEIGHTS_0: wgtAcc };
    if (includeColor && m.col) {
      // Pad RGB Uint8 to RGBA or keep VEC3 Uint8 (stride=3 -> better VEC4 normalized Uint8 for 4-byte alignment)
      const rgba = new Uint8Array(m.totalV * 4);
      for (let i = 0; i < m.totalV; i++) {
        rgba[i * 4] = m.col[i * 3];
        rgba[i * 4 + 1] = m.col[i * 3 + 1];
        rgba[i * 4 + 2] = m.col[i * 3 + 2];
        rgba[i * 4 + 3] = 255;
      }
      attrs.COLOR_0 = addAcc(pushBuffer(rgba, 34962), 5121, m.totalV, 'VEC4', { normalized: true });
    }
    return { attributes: attrs, indices: idxAcc, material: includeColor ? 0 : 1 };
  };

  const musPrim = addMeshToGltf(musclesMerged, true);
  const skelPrim = addMeshToGltf(skelMerged, false);
  const ibmAcc = addAcc(pushBuffer(invBindMats), 5126, joints.length, 'MAT4');

  const outGltf = {
    asset: {
      version: '2.0',
      generator: 'PoseStudio Anatomy Pipeline',
      copyright: 'CC BY-SA 4.0 (BodyParts3D / Z-Anatomy / Charleeh/ecorche + MakeHuman CC0 rig)',
    },
    scene: 0,
    scenes: [{ nodes: [rootJointIdx, musNodeIdx, skelNodeIdx] }],
    nodes: gltfNodes,
    skins: [
      {
        joints: joints.map((_, i) => i),
        inverseBindMatrices: ibmAcc,
        skeleton: rootJointIdx,
      },
    ],
    materials: [
      {
        name: 'EcorcheMuscles',
        pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], roughnessFactor: 0.7, metallicFactor: 0.02 },
      },
      {
        name: 'EcorcheSkeleton',
        pbrMetallicRoughness: { baseColorFactor: [0.93, 0.91, 0.87, 1], roughnessFactor: 0.72, metallicFactor: 0.02 },
      },
    ],
    meshes: [
      { name: 'ecorche_muscles', primitives: [musPrim] },
      { name: 'ecorche_skeleton', primitives: [skelPrim] },
    ],
    buffers: [{ byteLength: binOffset }],
    bufferViews,
    accessors,
  };

  writeGlb(MODEL_OUT, outGltf, binChunks);
  console.log(`Wrote ${MODEL_OUT} (${(fs.statSync(MODEL_OUT).size / (1024 * 1024)).toFixed(2)} MB)`);
}

// -----------------------------------------------------------------------------
// Main Entry
// -----------------------------------------------------------------------------
async function main() {
  fs.mkdirSync(TEX_DIR, { recursive: true });
  await ensureEcorcheCached();

  const { muscleMeshes, skeletonMeshes } = loadEcorcheData();
  const spatial = buildSpatialSamples(muscleMeshes, skeletonMeshes);

  const { gltf: realGltf, bin: realBin } = parseGlb(REALISTIC_GLB);
  const realSkinData = poseSkeletonToEcorcheStand(realGltf, realBin, 13, 8, 1.5);
  const realSkinned = skinMeshToPose(realGltf, realBin, 0, realSkinData);
  const { alignedPos: realAlignedPos } = fitTargetPointsToEcorche(realSkinned, 1.714);

  bakeRealisticTextures(realGltf, realBin, realSkinned, realAlignedPos, spatial);
  bakeMannequinVertexAnatomy(MALE_MANNEQUIN_GLB, path.join(TEX_DIR, 'mannequin-male-anatomy.bin'), spatial);
  bakeMannequinVertexAnatomy(FEMALE_MANNEQUIN_GLB, path.join(TEX_DIR, 'mannequin-female-anatomy.bin'), spatial);

  buildRiggedEcorcheGlb(
    muscleMeshes,
    skeletonMeshes,
    realGltf,
    realSkinData,
    realSkinned,
    realAlignedPos,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
