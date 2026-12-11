export type TerminalThemeId =
  | 'nextterm-dark'
  | 'mobaxterm-classic'
  | 'one-dark'
  | 'tokyo-night'
  | 'dracula'
  | 'nord'
  | 'monokai'
  | 'solarized-dark'
  | 'light-paper';

export interface TerminalThemePreset {
  id: TerminalThemeId;
  name: string;
  description: string;
  isLight?: boolean;
  colors: {
    background: string;
    foreground: string;
    cursor: string;
    cursorAccent: string;
    selectionBackground: string;
    black: string;
    red: string;
    green: string;
    yellow: string;
    blue: string;
    magenta: string;
    cyan: string;
    white: string;
    brightBlack: string;
    brightRed: string;
    brightGreen: string;
    brightYellow: string;
    brightBlue: string;
    brightMagenta: string;
    brightCyan: string;
    brightWhite: string;
  };
}

export const TERMINAL_THEMES: TerminalThemePreset[] = [
  {
    id: 'nextterm-dark',
    name: 'NextTerm 深蓝黑',
    description: '高对比默认深色护眼主题',
    colors: {
      background: '#0a0e14',
      foreground: '#f0f6fc',
      cursor: '#60a5fa',
      cursorAccent: '#0a0e14',
      selectionBackground: 'rgba(59, 130, 246, 0.38)',
      black: '#1f2937',
      red: '#f87171',
      green: '#4ade80',
      yellow: '#fbbf24',
      blue: '#60a5fa',
      magenta: '#c084fc',
      cyan: '#22d3ee',
      white: '#e5e7eb',
      brightBlack: '#6b7280',
      brightRed: '#fca5a5',
      brightGreen: '#86efac',
      brightYellow: '#fde68a',
      brightBlue: '#93c5fd',
      brightMagenta: '#d8b4fe',
      brightCyan: '#67e8f9',
      brightWhite: '#ffffff',
    },
  },
  {
    id: 'mobaxterm-classic',
    name: 'MobaXterm 经典深灰',
    description: '沉稳纯正深炭黑与高对比清晰文字',
    colors: {
      background: '#1c1c1c',
      foreground: '#e5e5e5',
      cursor: '#e5e5e5',
      cursorAccent: '#1c1c1c',
      selectionBackground: 'rgba(59, 130, 246, 0.42)',
      black: '#000000',
      red: '#e05252',
      green: '#4ec968',
      yellow: '#e5c05b',
      blue: '#4d98f0',
      magenta: '#c678dd',
      cyan: '#46c2cb',
      white: '#d4d4d4',
      brightBlack: '#767676',
      brightRed: '#f47171',
      brightGreen: '#72e088',
      brightYellow: '#f5d77f',
      brightBlue: '#78b5ff',
      brightMagenta: '#dc9ef0',
      brightCyan: '#6ee0e8',
      brightWhite: '#ffffff',
    },
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    description: '柔和蓝紫夜间色调',
    colors: {
      background: '#1a1b26',
      foreground: '#c0caf5',
      cursor: '#7aa2f7',
      cursorAccent: '#1a1b26',
      selectionBackground: 'rgba(122, 162, 247, 0.32)',
      black: '#15161e',
      red: '#f7768e',
      green: '#9ece6a',
      yellow: '#e0af68',
      blue: '#7aa2f7',
      magenta: '#bb9af7',
      cyan: '#7dcfff',
      white: '#a9b1d6',
      brightBlack: '#565f89',
      brightRed: '#ff899d',
      brightGreen: '#9fe044',
      brightYellow: '#faba4a',
      brightBlue: '#8db0ff',
      brightMagenta: '#c7a9ff',
      brightCyan: '#a4daff',
      brightWhite: '#c0caf5',
    },
  },
  {
    id: 'one-dark',
    name: 'One Dark Pro',
    description: '经典 Atom / VS Code 暗色',
    colors: {
      background: '#1e2127',
      foreground: '#abb2bf',
      cursor: '#528bff',
      cursorAccent: '#1e2127',
      selectionBackground: 'rgba(82, 139, 255, 0.32)',
      black: '#282c34',
      red: '#e06c75',
      green: '#98c379',
      yellow: '#e5c07b',
      blue: '#61afef',
      magenta: '#c678dd',
      cyan: '#56b6c2',
      white: '#dcdfe4',
      brightBlack: '#5c6370',
      brightRed: '#e88388',
      brightGreen: '#a8cc8c',
      brightYellow: '#dbab79',
      brightBlue: '#71bef2',
      brightMagenta: '#d290e4',
      brightCyan: '#66c2cd',
      brightWhite: '#ffffff',
    },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    description: '高饱和鲜明霓虹配色',
    colors: {
      background: '#1e1f29',
      foreground: '#f8f8f2',
      cursor: '#bd93f9',
      cursorAccent: '#1e1f29',
      selectionBackground: 'rgba(189, 147, 249, 0.32)',
      black: '#21222c',
      red: '#ff5555',
      green: '#50fa7b',
      yellow: '#f1fa8c',
      blue: '#bd93f9',
      magenta: '#ff79c6',
      cyan: '#8be9fd',
      white: '#f8f8f2',
      brightBlack: '#6272a4',
      brightRed: '#ff6e6e',
      brightGreen: '#69ff94',
      brightYellow: '#ffffa5',
      brightBlue: '#d6acff',
      brightMagenta: '#ff92df',
      brightCyan: '#a4ffff',
      brightWhite: '#ffffff',
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    description: '北欧冷灰蓝低疲劳配色',
    colors: {
      background: '#242933',
      foreground: '#eceff4',
      cursor: '#88c0d0',
      cursorAccent: '#242933',
      selectionBackground: 'rgba(136, 192, 208, 0.3)',
      black: '#3b4252',
      red: '#bf616a',
      green: '#a3be8c',
      yellow: '#ebcb8b',
      blue: '#81a1c1',
      magenta: '#b48ead',
      cyan: '#88c0d0',
      white: '#e5e9f0',
      brightBlack: '#616e88',
      brightRed: '#d08770',
      brightGreen: '#b7d0a0',
      brightYellow: '#f2d9a4',
      brightBlue: '#8fbcbb',
      brightMagenta: '#c9a6c2',
      brightCyan: '#9fd3e1',
      brightWhite: '#eceff4',
    },
  },
  {
    id: 'monokai',
    name: 'Monokai Pro',
    description: '暖炭黑与明快语法高亮',
    colors: {
      background: '#1e1d20',
      foreground: '#fcfcfa',
      cursor: '#ffd866',
      cursorAccent: '#1e1d20',
      selectionBackground: 'rgba(255, 216, 102, 0.28)',
      black: '#2d2a2e',
      red: '#ff6188',
      green: '#a9dc76',
      yellow: '#ffd866',
      blue: '#fc9867',
      magenta: '#ab9df2',
      cyan: '#78dce8',
      white: '#fcfcfa',
      brightBlack: '#727072',
      brightRed: '#ff7a99',
      brightGreen: '#baf088',
      brightYellow: '#ffe285',
      brightBlue: '#ffb085',
      brightMagenta: '#c0b5f8',
      brightCyan: '#95e7f1',
      brightWhite: '#ffffff',
    },
  },
  {
    id: 'solarized-dark',
    name: 'Solarized Dark',
    description: '经典精密护眼青蓝暗色',
    colors: {
      background: '#002b36',
      foreground: '#93a1a1',
      cursor: '#268bd2',
      cursorAccent: '#002b36',
      selectionBackground: 'rgba(38, 139, 210, 0.35)',
      black: '#073642',
      red: '#dc322f',
      green: '#859900',
      yellow: '#b58900',
      blue: '#268bd2',
      magenta: '#d33682',
      cyan: '#2aa198',
      white: '#eee8d5',
      brightBlack: '#586e75',
      brightRed: '#cb4b16',
      brightGreen: '#9fb800',
      brightYellow: '#d6a400',
      brightBlue: '#4ba4e3',
      brightMagenta: '#6c71c4',
      brightCyan: '#3ec7bd',
      brightWhite: '#fdf6e3',
    },
  },
  {
    id: 'light-paper',
    name: '明亮纸白 (Light)',
    description: '强光环境高清晰浅色终端',
    isLight: true,
    colors: {
      background: '#f8fafc',
      foreground: '#1e293b',
      cursor: '#2563eb',
      cursorAccent: '#f8fafc',
      selectionBackground: 'rgba(37, 99, 235, 0.22)',
      black: '#0f172a',
      red: '#dc2626',
      green: '#16a34a',
      yellow: '#ca8a04',
      blue: '#2563eb',
      magenta: '#9333ea',
      cyan: '#0891b2',
      white: '#cbd5e1',
      brightBlack: '#64748b',
      brightRed: '#ef4444',
      brightGreen: '#22c55e',
      brightYellow: '#eab308',
      brightBlue: '#3b82f6',
      brightMagenta: '#a855f7',
      brightCyan: '#06b6d4',
      brightWhite: '#ffffff',
    },
  },
];

export const UI_SCALE_OPTIONS = [0.85, 0.9, 1, 1.1, 1.2, 1.25, 1.35, 1.5] as const;

export const FONT_FAMILY_PRESETS = [
  { label: 'Cascadia Mono (Windows 11 推荐)', value: 'Cascadia Mono' },
  { label: 'Cascadia Code', value: 'Cascadia Code' },
  { label: 'Consolas', value: 'Consolas' },
  { label: 'JetBrains Mono', value: 'JetBrains Mono' },
  { label: 'Fira Code', value: 'Fira Code' },
  { label: 'Sarasa Mono SC', value: 'Sarasa Mono SC' },
] as const;

export function getTerminalTheme(id?: string): TerminalThemePreset {
  return TERMINAL_THEMES.find((t) => t.id === id) ?? TERMINAL_THEMES[0];
}

export function buildTerminalFontStack(primaryFont?: string): string {
  const clean = (primaryFont || 'Cascadia Mono').replace(/['"]/g, '').trim() || 'Cascadia Mono';
  const fallbacks = ['Cascadia Mono', 'JetBrains Mono', 'Consolas', 'Microsoft YaHei UI', 'monospace'];
  const list = [clean, ...fallbacks.filter((f) => f.toLowerCase() !== clean.toLowerCase())];
  return list.map((f) => (f === 'monospace' ? f : `'${f}'`)).join(', ');
}
