import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KoladaDescriptorConfig } from '@/datasets/kolada/factory';
import { makeKoladaDescriptor, withKoladaYears } from '@/datasets/kolada/factory';
import { fetchKoladaYears } from '@/datasets/kolada/api';
import type { DatasetDescriptor } from '@/datasets/types';

const STORAGE_KEY = 'kolada-pinned';

function loadConfigs(): KoladaDescriptorConfig[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as KoladaDescriptorConfig[]) : [];
  } catch {
    return [];
  }
}

function saveConfigs(configs: KoladaDescriptorConfig[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(configs));
}

export interface PinnedKoladaState {
  configs:      KoladaDescriptorConfig[];
  descriptors:  DatasetDescriptor[];
  pinnedKpiIds: Set<string>;
  pin:          (cfg: KoladaDescriptorConfig) => void;
  unpin:        (kpiId: string) => void;
}

export function usePinnedKolada(): PinnedKoladaState {
  const [configs, setConfigs] = useState<KoladaDescriptorConfig[]>(loadConfigs);

  const pin = useCallback((cfg: KoladaDescriptorConfig) => {
    setConfigs(prev => {
      if (prev.some(c => c.kpiId === cfg.kpiId)) { return prev; }
      const next = [...prev, cfg];
      saveConfigs(next);
      return next;
    });
  }, []);

  const unpin = useCallback((kpiId: string) => {
    setConfigs(prev => {
      const next = prev.filter(c => c.kpiId !== kpiId);
      saveConfigs(next);
      return next;
    });
  }, []);

  // An indicator comes from the catalogue without its years, which Kolada has to be
  // asked for (one small request). Until the answer is in it offers the default
  // range; one pinned before this was asked gets its years the same way. An
  // indicator that fails is left for the next visit.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const { kpiId, yearsByLevel } of configs) {
      if (yearsByLevel || asked.current.has(kpiId)) { continue; }
      asked.current.add(kpiId);
      fetchKoladaYears(kpiId)
        .then(years => setConfigs(prev => {
          const next = prev.map(c => c.kpiId === kpiId ? withKoladaYears(c, years) : c);
          saveConfigs(next);
          return next;
        }))
        .catch(err => console.warn(`Kolada years for ${kpiId}:`, err));
    }
  }, [configs]);

  const descriptors = useMemo(() => configs.map(makeKoladaDescriptor), [configs]);
  const pinnedKpiIds = useMemo(() => new Set(configs.map(c => c.kpiId)), [configs]);

  return { configs, descriptors, pinnedKpiIds, pin, unpin };
}
