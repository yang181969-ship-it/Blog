// 日期：只认写成 2026-04-19 这样、日历上真有的一天（2026-02-30、2026-99-99 都不行）
//   new Date("2026-02-30") 有的写法会悄悄变成 3 月 2 日，所以转回来再比一次
export const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
