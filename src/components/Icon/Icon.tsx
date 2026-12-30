/** Every icon of the admin panel. One line style, drawn in a box of 24 x 24. */
const PATHS = {
  arrow: 'M4 12h16M14 6l6 6-6 6',
  back: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6',
  bag: 'M5 8h14l-1 12H6zM9 10V6a3 3 0 0 1 6 0v4',
  bank: 'M3 6h18v12H3zM3 10h18M7 15h4',
  bill: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  box: 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9',
  chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3',
  chat: 'M4 5h16v11H10l-5 4v-4H4z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3.500 2',
  close: 'M6 6l12 12M18 6L6 18',
  control: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4M9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  down: 'M6 9l6 6 6-6',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  idCard: 'M3 6h18v12H3zM7 10h4v4H7zM14 10h4M14 14h4',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 11v5.500M12 7.800h.01',
  jar: 'M7 4h10v3H7zM6 10c0-2 1-3 1-3h10s1 1 1 3v10H6zM9 13h6v4H9z',
  key: 'M8 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8M12 12h9M18 12v3.500',
  letter: 'M3 6h18v12H3zM3 7l9 7 9-7',
  lines: 'M4 6h16M4 11h10M4 16h13',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  news: 'M4 5h13v14H4zM17 9h3v8a2 2 0 0 1-3 2M7 9h7M7 13h7M7 16h4',
  page: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M3 20c.5-4 3-6 6-6s5.500 2 6 6M16 5a3 3 0 0 1 0 6M17 14c2.500.5 3.800 2.500 4 5',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.500 20c1.200-4 4-6 7.500-6s6.300 2 7.500 6',
  phone: 'M6 3h3l2 5-2 1.500a12 12 0 0 0 5.500 5.500L16 13l5 2v3a3 3 0 0 1-3 3C10 21 3 14 3 6a3 3 0 0 1 3-3',
  photo: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 5M15.500 9h.01',
  question: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.7.3-1 .8-1 1.700M12 16.500h.01',
  rupee: 'M7 5h10M7 9h10M14 5c0 5-3 6-7 6l7 8',
  send: 'M4 12l16-8-5 16-3-7zM12 13l8-9',
  sent: 'M4 4h16v12H9l-5 4zM8 10h.01M12 10h.01M16 10h.01',
  star: 'M12 4l2.500 5.200 5.500.8-4 4 1 5.700-5-2.800-5 2.800 1-5.700-4-4 5.500-.8z',
  tag: 'M4 4h8l8 8-8 8-8-8zM8.500 8.500h.01',
  tick: 'M5 12.500l4.500 4.500L19 7.500',
  truck: 'M2 6h12v10H2zM14 10h4l4 3v3h-8M7 18.500a1.800 1.800 0 1 0 0-3.600M17.500 18.500a1.800 1.800 0 1 0 0-3.600',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
