import { validSnapshot } from '../backup.js';
import { localDate } from '../records.js';
import { defaultLifestyle } from '../lifestyle.js';
import { defaultWellbeing, shiftDate } from '../wellbeing.js';
import { foodFingerprint } from '../next-day.js';

// Synthetic records for demonstrations, never measurements or personal recommendations.
const menus = [
  [
    ['燕麦酸奶与香蕉', '1 碗', 475, 20, 65, 15],
    ['鸡胸肉杂粮饭与西兰花', '1 份', 650, 38, 82, 18],
    ['番茄豆腐与米饭', '1 份', 610, 25, 80, 21],
    ['苹果与无盐坚果', '1 份', 245, 5, 32, 12],
  ],
  [
    ['鸡蛋全麦吐司与牛奶', '1 份', 480, 24, 55, 18],
    ['清蒸鱼与杂粮饭', '1 份', 680, 40, 84, 20],
    ['香菇鸡肉面与青菜', '1 碗', 620, 32, 78, 19],
    ['橙子与原味酸奶', '1 份', 210, 9, 35, 4],
  ],
  [
    ['豆浆、鸡蛋与玉米', '1 份', 460, 23, 58, 15],
    ['牛肉蔬菜饭', '1 份', 700, 36, 90, 22],
    ['西兰花炒虾仁与米饭', '1 份', 600, 33, 76, 18],
    ['猕猴桃与牛奶', '1 份', 220, 9, 32, 7],
  ],
];
const meals = ['breakfast', 'lunch', 'dinner', 'snack'];
const notice = '虚构演示数据 · 数值仅供界面演示';
const demoId = (kind, date) => `demo-month-v1-${kind}-${date}`;

export function createDemoSnapshot(now = new Date()) {
  const end = localDate(now);
  const dates = Array.from({ length: 30 }, (_, index) => shiftDate(end, index - 29));
  const records = dates.flatMap((date, day) => menus[day % menus.length].map(
    ([food, portion, calories, protein, carbs, fat], index) => ({
      id: demoId(meals[index], date), date, meal: meals[index], food, portion,
      calories: day % 10 === 1 && index === 3 ? null : calories,
      protein, carbs, fat,
      sugars: [13, 6, 7, 18][index],
      fiber: [5, 8, 7, 3][index],
      saturatedFat: [3, 4, 3, 1][index],
      vitaminC: [18, 45, 35, 40][index],
      vitaminD: index === 3 ? null : 1.2,
      calcium: [230, 160, 200, 180][index],
      sodium: [300, 650, 600, 40][index],
      potassium: [420, 650, 600, 320][index],
      water: [250, 300, 320, 180][index],
      note: notice, nutritionSource: notice, source: 'demo',
    })
  ));
  const workouts = dates.filter((_, index) => index % 7 < 5).map((date, index) => ({
    id: demoId('workout', date), date,
    type: index % 3 === 0 ? 'strength' : index % 3 === 1 ? 'running' : 'hiking',
    exercise: index % 3 === 0 ? 'bodyweight' : index % 3 === 1 ? 'running' : 'hiking',
    minutes: [25, 30, 40][index % 3], intensity: 'moderate',
    weight: 65, done: true, details: notice,
  }));
  const wellbeing = defaultWellbeing();
  wellbeing.hydration = dates.flatMap(date => [350, 500, 450].map((ml, index) => ({
    id: demoId('water-' + index, date), date, ml,
  })));
  wellbeing.measurements = dates.filter((_, index) => index % 3 === 0 || index === 29).map((date, index) => ({
    id: demoId('body', date), date, weight: [65.2, 65.1, 65.3, 65.2][index % 4],
    waist: 78 + index % 2, hip: 94,
  }));
  wellbeing.pantry = [
    { id: demoId('tomato', end), name: '番茄', amount: 400, unit: 'g', expires: shiftDate(end, 2) },
    { id: demoId('egg', end), name: '鸡蛋', amount: 6, unit: '个', expires: shiftDate(end, 7) },
  ];
  const lifestyle = defaultLifestyle();
  lifestyle.shopping = [
    { id: demoId('shopping-apple', end), name: '苹果3个', date: end, checked: false },
    { id: demoId('shopping-milk', end), name: '牛奶2盒', date: end, checked: true },
  ];
  const snapshot = {
    version: 4, records,
    fitness: {
      profile: { goal: 'health', weight: 65, height: 170, age: 28, sex: 'female', activity: 'moderate', experience: 'beginner', target: 2100 },
      workouts,
    },
    nextDay: {
      diet: 'balanced',
      reviews: Object.fromEntries(dates.map(date => [date, {
        complete: true, fingerprint: foodFingerprint(records.filter(record => record.date === date)),
        groups: { vegetables: 'present', fruit: 'present', grains: 'present', protein: 'present', calcium: 'present' },
      }])),
    },
    lifestyle, wellbeing,
  };
  if (!validSnapshot(snapshot)) throw Error('Invalid bundled demo data');
  return snapshot;
}
