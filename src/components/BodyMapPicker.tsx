import type { BoneName } from '../types/pose';
import { BONE_META } from '../lib/poseMath';

interface BodyMapPickerProps {
  selectedBone: BoneName | null;
  onSelectBone: (bone: BoneName) => void;
}

// Anatomical front-view joint coordinates (viewBox 0 0 180 230)
// Note: screen-left is model's right (-X), screen-right is model's left (+X)
const JOINT_NODES: Array<{ bone: BoneName; x: number; y: number; r?: number }> = [
  { bone: 'head', x: 90, y: 24, r: 7 },
  { bone: 'neck', x: 90, y: 42, r: 5 },
  { bone: 'chest', x: 90, y: 66, r: 7 },
  { bone: 'spine', x: 90, y: 90, r: 6 },
  { bone: 'hips', x: 90, y: 112, r: 7 },

  // Model's Right (Viewer Left)
  { bone: 'rightShoulder', x: 72, y: 54, r: 5 },
  { bone: 'rightUpperArm', x: 56, y: 58, r: 6 },
  { bone: 'rightLowerArm', x: 46, y: 90, r: 6 },
  { bone: 'rightHand', x: 38, y: 120, r: 5.5 },

  // Model's Left (Viewer Right)
  { bone: 'leftShoulder', x: 108, y: 54, r: 5 },
  { bone: 'leftUpperArm', x: 124, y: 58, r: 6 },
  { bone: 'leftLowerArm', x: 134, y: 90, r: 6 },
  { bone: 'leftHand', x: 142, y: 120, r: 5.5 },

  // Legs
  { bone: 'rightUpperLeg', x: 74, y: 124, r: 6.5 },
  { bone: 'rightLowerLeg', x: 72, y: 168, r: 6 },
  { bone: 'rightFoot', x: 70, y: 210, r: 5.5 },

  { bone: 'leftUpperLeg', x: 106, y: 124, r: 6.5 },
  { bone: 'leftLowerLeg', x: 108, y: 168, r: 6 },
  { bone: 'leftFoot', x: 110, y: 210, r: 5.5 },
];

const SKELETON_LINKS: Array<[number, number, number, number]> = [
  [90, 24, 90, 112], // head -> hips
  [56, 58, 124, 58], // shoulder line
  [56, 58, 46, 90],
  [46, 90, 38, 120], // right arm
  [124, 58, 134, 90],
  [134, 90, 142, 120], // left arm
  [74, 124, 106, 124], // pelvis line
  [74, 124, 72, 168],
  [72, 168, 70, 210], // right leg
  [106, 124, 108, 168],
  [108, 168, 110, 210], // left leg
];

export function BodyMapPicker({ selectedBone, onSelectBone }: BodyMapPickerProps) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50/80 p-3">
      <div className="mb-1 flex w-full items-center justify-between text-[11px] text-slate-500">
        <span>右半身</span>
        <span className="font-semibold text-slate-700">
          {selectedBone ? BONE_META[selectedBone].label : '部位をタップして選択'}
        </span>
        <span>左半身</span>
      </div>

      <svg
        viewBox="0 0 180 228"
        className="h-44 w-auto select-none"
        role="img"
        aria-label="人体マップから関節を選択"
      >
        {/* Subtle Body Silhouette */}
        <g fill="#e2e8f0" stroke="#cbd5e1" strokeWidth="1.2">
          <circle cx="90" cy="24" r="14" />
          <path d="M62 52 Q90 44 118 52 L111 114 Q90 120 69 114 Z" />
          <path d="M56 54 L36 122 L44 125 L64 64 Z" />
          <path d="M124 54 L144 122 L136 125 L116 64 Z" />
          <path d="M70 116 L66 212 L78 212 L84 122 Z" />
          <path d="M110 116 L114 212 L102 212 L96 122 Z" />
        </g>

        {/* Bone Links */}
        <g stroke="#94a3b8" strokeWidth="2.2" strokeLinecap="round">
          {SKELETON_LINKS.map(([x1, y1, x2, y2], idx) => (
            <line key={idx} x1={x1} y1={y1} x2={x2} y2={y2} />
          ))}
        </g>

        {/* Clickable Joint Nodes */}
        {JOINT_NODES.map((node) => {
          const isSelected = selectedBone === node.bone;
          const r = node.r ?? 6;
          return (
            <g
              key={node.bone}
              onClick={() => onSelectBone(node.bone)}
              className="cursor-pointer"
            >
              <title>{BONE_META[node.bone].label}</title>
              <circle cx={node.x} cy={node.y} r={14} fill="transparent" />
              {isSelected && (
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={r + 4.5}
                  fill="#4f46e5"
                  fillOpacity="0.22"
                />
              )}
              <circle
                cx={node.x}
                cy={node.y}
                r={isSelected ? r + 1.5 : r}
                fill={isSelected ? '#4f46e5' : '#ffffff'}
                stroke={isSelected ? '#312e81' : '#475569'}
                strokeWidth={isSelected ? '2.2' : '1.6'}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
