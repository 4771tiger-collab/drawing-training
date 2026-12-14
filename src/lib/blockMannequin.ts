import * as THREE from 'three';

function applyFlatVertexColor(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const posAttr = geo.getAttribute('position');
  const count = posAttr.count;
  const col = new THREE.Color(hex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function makePart(
  name: string,
  geo: THREE.BufferGeometry,
  colorHex: number,
  mat: THREE.Material,
  pos?: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number],
): THREE.Mesh {
  applyFlatVertexColor(geo, colorHex);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  if (pos) mesh.position.set(...pos);
  if (rot) mesh.rotation.set(...rot);
  if (scale) mesh.scale.set(...scale);
  return mesh;
}

function makeLimbBetween(
  name: string,
  fromPos: THREE.Vector3,
  toPos: THREE.Vector3,
  rTop: number,
  rBottom: number,
  colorHex: number,
  mat: THREE.Material,
  radialSegments = 8,
  scaleXZ: [number, number] = [1, 1],
): THREE.Mesh {
  const diff = toPos.clone().sub(fromPos);
  const len = Math.max(0.02, diff.length());
  const geo = new THREE.CylinderGeometry(rTop, rBottom, len, radialSegments, 1);
  applyFlatVertexColor(geo, colorHex);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.position.copy(diff).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), diff.clone().normalize());
  mesh.scale.set(scaleXZ[0], 1, scaleXZ[1]);
  return mesh;
}

/**
 * Builds a zero-network, artist-grade Loomis/Bridgman planar block mannequin (~1.72m)
 * with bone names compatible with `humanoidRig.ts`.
 */
export function buildBlockMannequinScene(): THREE.Group {
  const sceneRoot = new THREE.Group();
  sceneRoot.name = 'block-mannequin-scene';

  const baseMat = new THREE.MeshStandardMaterial({
    color: 0xe6dfd3,
    roughness: 0.72,
    metalness: 0.04,
  });

  // Palette for color-coded anatomical block mode
  const COL_HEAD = 0xf1e7d8;
  const COL_TORSO = 0x93c5fd; // chest blue
  const COL_WAIST = 0xdbeafe;
  const COL_PELVIS = 0xfca5a5; // pelvis coral
  const COL_LEFT = 0xa7f3d0; // left side mint
  const COL_RIGHT = 0xfde68a; // right side warm gold
  const COL_JOINT = 0x94a3b8;
  const COL_GUIDE = 0x334155;

  const rootNode = new THREE.Object3D();
  rootNode.name = 'Root';
  sceneRoot.add(rootNode);

  // Spine & Head chain
  const pelvis = new THREE.Bone();
  pelvis.name = 'pelvis';
  pelvis.position.set(0, 0.94, 0);
  rootNode.add(pelvis);

  const spine01 = new THREE.Bone();
  spine01.name = 'spine_01';
  spine01.position.set(0, 0.11, 0);
  pelvis.add(spine01);

  const spine02 = new THREE.Bone();
  spine02.name = 'spine_02';
  spine02.position.set(0, 0.12, 0);
  spine01.add(spine02);

  const spine03 = new THREE.Bone();
  spine03.name = 'spine_03';
  spine03.position.set(0, 0.14, 0);
  spine02.add(spine03);

  const neck01 = new THREE.Bone();
  neck01.name = 'neck_01';
  neck01.position.set(0, 0.16, 0);
  spine03.add(neck01);

  const head = new THREE.Bone();
  head.name = 'head';
  head.position.set(0, 0.08, 0);
  neck01.add(head);

  // Pelvis planar wedge + front guide
  pelvis.add(
    makePart(
      'block_pelvis',
      new THREE.CylinderGeometry(0.122, 0.104, 0.145, 8),
      COL_PELVIS,
      baseMat,
      [0, -0.01, 0],
      [0, Math.PI / 8, 0],
      [1.22, 1, 0.78],
    ),
  );
  pelvis.add(
    makePart(
      'block_guide_pelvis_center',
      new THREE.BoxGeometry(0.01, 0.135, 0.012),
      COL_GUIDE,
      baseMat,
      [0, -0.01, 0.095],
    ),
  );

  // Waist / Abdomen block
  spine01.add(
    makePart(
      'block_waist',
      new THREE.CylinderGeometry(0.108, 0.114, 0.15, 8),
      COL_WAIST,
      baseMat,
      [0, 0.055, 0],
      [0, Math.PI / 8, 0],
      [1.14, 1, 0.76],
    ),
  );

  // Ribcage / Chest planar prism + sternum guide
  spine03.add(
    makePart(
      'block_chest',
      new THREE.CylinderGeometry(0.148, 0.112, 0.22, 8),
      COL_TORSO,
      baseMat,
      [0, 0.035, 0],
      [0, Math.PI / 8, 0],
      [1.16, 1, 0.76],
    ),
  );
  spine03.add(
    makePart(
      'block_guide_sternum',
      new THREE.BoxGeometry(0.01, 0.2, 0.012),
      COL_GUIDE,
      baseMat,
      [0, 0.038, 0.104],
    ),
  );
  spine03.add(
    makePart(
      'block_guide_chest_line',
      new THREE.BoxGeometry(0.24, 0.009, 0.012),
      COL_GUIDE,
      baseMat,
      [0, 0.075, 0.103],
    ),
  );

  // Neck cylinder
  neck01.add(
    makePart(
      'block_neck',
      new THREE.CylinderGeometry(0.044, 0.052, 0.105, 8),
      COL_HEAD,
      baseMat,
      [0, 0.04, 0.004],
    ),
  );

  // Head: Cranium + Jaw wedge + Facial Cross-Hair Guides + Ears
  head.add(
    makePart(
      'block_cranium',
      new THREE.SphereGeometry(0.086, 14, 10),
      COL_HEAD,
      baseMat,
      [0, 0.108, -0.004],
      undefined,
      [0.86, 1.05, 0.96],
    ),
  );
  head.add(
    makePart(
      'block_jaw',
      new THREE.CylinderGeometry(0.068, 0.036, 0.09, 6),
      COL_HEAD,
      baseMat,
      [0, 0.042, 0.022],
      [0.14, Math.PI / 6, 0],
      [0.92, 1, 0.85],
    ),
  );
  // Facial vertical centerline & brow horizontal line (Loomis cross)
  head.add(
    makePart(
      'block_guide_face_vertical',
      new THREE.BoxGeometry(0.008, 0.155, 0.014),
      COL_GUIDE,
      baseMat,
      [0, 0.084, 0.076],
      [-0.08, 0, 0],
    ),
  );
  head.add(
    makePart(
      'block_guide_face_brow',
      new THREE.BoxGeometry(0.132, 0.008, 0.014),
      COL_GUIDE,
      baseMat,
      [0, 0.104, 0.075],
    ),
  );
  // Nose prism so facing direction is obvious from side & top/bottom
  head.add(
    makePart(
      'block_nose',
      new THREE.ConeGeometry(0.014, 0.034, 4),
      COL_HEAD,
      baseMat,
      [0, 0.084, 0.089],
      [Math.PI / 2, Math.PI / 4, 0],
    ),
  );
  // Ears
  for (const s of [1, -1] as const) {
    head.add(
      makePart(
        `block_ear_${s > 0 ? 'l' : 'r'}`,
        new THREE.CylinderGeometry(0.022, 0.022, 0.012, 8),
        COL_JOINT,
        baseMat,
        [s * 0.076, 0.09, -0.004],
        [0, 0, Math.PI / 2],
        [1.1, 1, 0.75],
      ),
    );
  }

  // Arms + Hands + Fingers
  const buildArm = (sideSign: 1 | -1) => {
    const suffix = sideSign > 0 ? '_l' : '_r';
    const limbColor = sideSign > 0 ? COL_LEFT : COL_RIGHT;

    const clavicle = new THREE.Bone();
    clavicle.name = `clavicle${suffix}`;
    clavicle.position.set(sideSign * 0.04, 0.125, 0.01);
    spine03.add(clavicle);

    const upperarm = new THREE.Bone();
    upperarm.name = `upperarm${suffix}`;
    upperarm.position.set(sideSign * 0.145, -0.01, -0.01);
    clavicle.add(upperarm);

    const lowerarm = new THREE.Bone();
    lowerarm.name = `lowerarm${suffix}`;
    lowerarm.position.set(sideSign * 0.018, -0.275, 0.012);
    upperarm.add(lowerarm);

    const hand = new THREE.Bone();
    hand.name = `hand${suffix}`;
    hand.position.set(sideSign * 0.008, -0.255, 0.014);
    lowerarm.add(hand);

    // Shoulder joint sphere + Upper arm + Elbow sphere + Forearm + Wrist sphere
    upperarm.add(
      makePart(`block_sh_joint${suffix}`, new THREE.SphereGeometry(0.044, 10, 8), COL_JOINT, baseMat),
    );
    upperarm.add(
      makeLimbBetween(
        `block_upperarm${suffix}`,
        new THREE.Vector3(0, 0, 0),
        lowerarm.position,
        0.043,
        0.036,
        limbColor,
        baseMat,
        8,
      ),
    );

    lowerarm.add(
      makePart(`block_el_joint${suffix}`, new THREE.SphereGeometry(0.035, 10, 8), COL_JOINT, baseMat),
    );
    lowerarm.add(
      makeLimbBetween(
        `block_lowerarm${suffix}`,
        new THREE.Vector3(0, 0, 0),
        hand.position,
        0.036,
        0.026,
        limbColor,
        baseMat,
        8,
      ),
    );

    // Hand palm block
    hand.add(
      makePart(`block_wr_joint${suffix}`, new THREE.SphereGeometry(0.024, 8, 8), COL_JOINT, baseMat),
    );
    hand.add(
      makePart(
        `block_palm${suffix}`,
        new THREE.BoxGeometry(0.024, 0.072, 0.062),
        limbColor,
        baseMat,
        [0, -0.042, 0.004],
      ),
    );

    // Simplified 5-finger articulated bones so HandPosePreset curls fingers visibly
    const fingerSpecs: Array<{
      name: string;
      xOff: number;
      yOff: number;
      zOff: number;
      segLen: number;
      w: number;
    }> = [
      { name: 'thumb', xOff: sideSign * -0.01, yOff: -0.025, zOff: 0.036, segLen: 0.02, w: 0.014 },
      { name: 'index', xOff: 0, yOff: -0.078, zOff: 0.024, segLen: 0.024, w: 0.012 },
      { name: 'middle', xOff: 0, yOff: -0.08, zOff: 0.008, segLen: 0.026, w: 0.012 },
      { name: 'ring', xOff: 0, yOff: -0.079, zOff: -0.008, segLen: 0.024, w: 0.011 },
      { name: 'pinky', xOff: 0, yOff: -0.075, zOff: -0.023, segLen: 0.019, w: 0.01 },
    ];

    for (const f of fingerSpecs) {
      let parentBone: THREE.Object3D = hand;
      for (let seg = 1; seg <= 3; seg++) {
        const fb = new THREE.Bone();
        fb.name = `${f.name}_0${seg}${suffix}`;
        if (seg === 1) {
          fb.position.set(f.xOff, f.yOff, f.zOff);
          if (f.name === 'thumb') {
            fb.rotation.set(0.32, 0, sideSign * -0.2);
          }
        } else {
          fb.position.set(0, -f.segLen, 0);
        }
        parentBone.add(fb);
        fb.add(
          makePart(
            `block_${f.name}_0${seg}${suffix}`,
            new THREE.BoxGeometry(f.w, f.segLen * 0.92, f.w),
            limbColor,
            baseMat,
            [0, -f.segLen * 0.5, 0],
          ),
        );
        parentBone = fb;
      }
    }
  };

  buildArm(1);
  buildArm(-1);

  // Legs + Feet
  const buildLeg = (sideSign: 1 | -1) => {
    const suffix = sideSign > 0 ? '_l' : '_r';
    const limbColor = sideSign > 0 ? COL_LEFT : COL_RIGHT;

    const thigh = new THREE.Bone();
    thigh.name = `thigh${suffix}`;
    thigh.position.set(sideSign * 0.095, -0.04, 0);
    pelvis.add(thigh);

    const calf = new THREE.Bone();
    calf.name = `calf${suffix}`;
    calf.position.set(0, -0.41, 0.01);
    thigh.add(calf);

    const foot = new THREE.Bone();
    foot.name = `foot${suffix}`;
    foot.position.set(0, -0.41, -0.01);
    calf.add(foot);

    const ball = new THREE.Bone();
    ball.name = `ball${suffix}`;
    ball.position.set(0, -0.062, 0.12);
    foot.add(ball);

    thigh.add(
      makePart(`block_hip_joint${suffix}`, new THREE.SphereGeometry(0.056, 10, 8), COL_JOINT, baseMat),
    );
    thigh.add(
      makeLimbBetween(
        `block_thigh${suffix}`,
        new THREE.Vector3(0, 0, 0),
        calf.position,
        0.068,
        0.052,
        limbColor,
        baseMat,
        8,
      ),
    );

    calf.add(
      makePart(`block_knee_joint${suffix}`, new THREE.SphereGeometry(0.048, 10, 8), COL_JOINT, baseMat),
    );
    calf.add(
      makeLimbBetween(
        `block_calf${suffix}`,
        new THREE.Vector3(0, 0, 0),
        foot.position,
        0.052,
        0.036,
        limbColor,
        baseMat,
        8,
      ),
    );

    foot.add(
      makePart(`block_ankle_joint${suffix}`, new THREE.SphereGeometry(0.034, 8, 8), COL_JOINT, baseMat),
    );
    foot.add(
      makePart(
        `block_foot${suffix}`,
        new THREE.BoxGeometry(0.072, 0.054, 0.135),
        limbColor,
        baseMat,
        [0, -0.038, 0.045],
      ),
    );
    ball.add(
      makePart(
        `block_toe${suffix}`,
        new THREE.BoxGeometry(0.072, 0.032, 0.065),
        limbColor,
        baseMat,
        [0, -0.002, 0.03],
      ),
    );
  };

  buildLeg(1);
  buildLeg(-1);

  sceneRoot.updateMatrixWorld(true);
  return sceneRoot;
}
