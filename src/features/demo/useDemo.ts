import { useContext } from 'react';
import { DemoContext, type DemoContextValue } from '@/features/demo/demoContext';

export function useDemo(): DemoContextValue {
  const ctx = useContext(DemoContext);
  if (!ctx) {
    throw new Error('useDemo must be used inside DemoProvider');
  }
  return ctx;
}
