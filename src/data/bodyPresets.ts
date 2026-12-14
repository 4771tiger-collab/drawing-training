import type { MorphSettings } from '../types/pose';

export interface BodyPreset {
  id: string;
  label: string;
  morphs: MorphSettings;
}

export const MALE_BODY: MorphSettings = {
  gender: 1,
  muscle: 0.55,
  weight: 0,
  height: 0.15,
  age: 0,
  idealProportions: 0.5,
};

export const FEMALE_BODY: MorphSettings = {
  gender: -1,
  muscle: 0.1,
  weight: 0,
  height: 0,
  age: 0,
  idealProportions: 0.5,
};

export const BODY_PRESETS: BodyPreset[] = [
  { id: 'male', label: '男性', morphs: MALE_BODY },
  { id: 'female', label: '女性', morphs: FEMALE_BODY },
  {
    id: 'male-strong',
    label: '男性・筋肉質',
    morphs: { gender: 1, muscle: 1, weight: 0.1, height: 0.25, age: 0, idealProportions: 0.6 },
  },
  {
    id: 'female-strong',
    label: '女性・筋肉質',
    morphs: { gender: -1, muscle: 0.75, weight: -0.05, height: 0.1, age: 0, idealProportions: 0.6 },
  },
  {
    id: 'slim',
    label: 'やせ型',
    morphs: { gender: 0.6, muscle: -0.2, weight: -0.75, height: 0.2, age: 0, idealProportions: 0.5 },
  },
  {
    id: 'heavy',
    label: 'ふくよか',
    morphs: { gender: 0.5, muscle: -0.1, weight: 0.85, height: 0, age: 0, idealProportions: 0.1 },
  },
  {
    id: 'senior',
    label: '高齢',
    morphs: { gender: 0.8, muscle: -0.1, weight: 0.05, height: -0.15, age: 0.9, idealProportions: 0.1 },
  },
  {
    id: 'child',
    label: '少年・少女',
    morphs: { gender: 0, muscle: -0.25, weight: -0.2, height: -0.65, age: -0.75, idealProportions: 0 },
  },
  {
    id: 'neutral',
    label: '中性',
    morphs: { gender: 0, muscle: 0.2, weight: 0, height: 0, age: 0, idealProportions: 0.35 },
  },
];

export function matchesMorphs(a: MorphSettings, b: MorphSettings): boolean {
  return (Object.keys(a) as Array<keyof MorphSettings>).every((k) => Math.abs(a[k] - b[k]) < 0.005);
}
