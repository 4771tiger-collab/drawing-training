import * as THREE from 'three';

interface Sample {
  mesh: THREE.Mesh;
  index: number;
  bone: THREE.Object3D;
}

export interface BodySamples {
  /** Calls back with the current world position of each sampled skin point and the bone it belongs to. */
  forEach: (cb: (point: THREE.Vector3, bone: THREE.Object3D) => void) => void;
}

/** Roughly even directions on a sphere (Fibonacci lattice). */
function sphereDirections(n: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    out.push(new THREE.Vector3(Math.cos(golden * i) * r, y, Math.sin(golden * i) * r));
  }
  return out;
}

/**
 * Picks the outermost skin vertices of every bone, so that floor contact and camera framing can be
 * computed from the real body surface without skinning the whole mesh on the CPU.
 */
export function createBodySamples(meshes: THREE.Mesh[], directionsPerBone = 18): BodySamples {
  const dirs = sphereDirections(directionsPerBone);
  const samples: Sample[] = [];
  const v = new THREE.Vector3();

  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute('position');
    if (!position) continue;
    const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh) : null;
    const skinIndex = mesh.geometry.getAttribute('skinIndex');
    const skinWeight = mesh.geometry.getAttribute('skinWeight');
    const best = new Map<number, { score: Float64Array; index: Int32Array }>();

    for (let i = 0; i < position.count; i++) {
      let key = 0;
      if (skinned && skinIndex && skinWeight) {
        let max = -1;
        for (let k = 0; k < 4; k++) {
          const w = skinWeight.getComponent(i, k);
          if (w > max) {
            max = w;
            key = skinIndex.getComponent(i, k);
          }
        }
      }
      let entry = best.get(key);
      if (!entry) {
        entry = {
          score: new Float64Array(dirs.length).fill(-Infinity),
          index: new Int32Array(dirs.length).fill(-1),
        };
        best.set(key, entry);
      }
      v.fromBufferAttribute(position, i);
      for (let d = 0; d < dirs.length; d++) {
        const s = v.dot(dirs[d]);
        if (s > entry.score[d]) {
          entry.score[d] = s;
          entry.index[d] = i;
        }
      }
    }

    for (const [key, entry] of best) {
      const bone = skinned ? skinned.skeleton.bones[key] : mesh.parent;
      if (!bone) continue;
      for (const index of new Set(entry.index)) {
        if (index >= 0) samples.push({ mesh, index, bone });
      }
    }
  }

  const p = new THREE.Vector3();
  return {
    forEach: (cb) => {
      for (const s of samples) {
        s.mesh.getVertexPosition(s.index, p);
        p.applyMatrix4(s.mesh.matrixWorld);
        cb(p, s.bone);
      }
    },
  };
}
