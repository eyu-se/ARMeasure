import type { ReactNode } from 'react';
import './globals.css';

export const metadata = { title: 'Measurements', description: 'Measure rooms with a phone and get dimensioned floor plans.' };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
