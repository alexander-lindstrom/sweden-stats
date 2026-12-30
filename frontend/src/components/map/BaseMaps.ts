// Esri's free basemap services. No key needed; attribution is the only condition.
// Carto's keyless tiles were dropped in September 2026 when they started
// watermarking every tile with "API key required".
const ESRI_TILES       = 'https://server.arcgisonline.com/ArcGIS/rest/services';
export const ESRI_ATTRIBUTION = '© Esri, HERE, Garmin, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/**
 * Each base map is a stack of raster tile sets, drawn bottom to top. Esri splits
 * the light gray canvas into ground and labels, so the labelled variant is the
 * plain one plus the reference overlay.
 */
export const baseMapTiles: Record<'LightGray' | 'LightGrayLabels' | 'Satellite', { url: string; maxZoom: number }[]> = {
  LightGray: [
    esriTiles('Canvas/World_Light_Gray_Base', 16),
  ],
  LightGrayLabels: [
    esriTiles('Canvas/World_Light_Gray_Base', 16),
    esriTiles('Canvas/World_Light_Gray_Reference', 16),
  ],
  Satellite: [
    esriTiles('World_Imagery', 19),
  ],
};

function esriTiles(service: string, maxZoom: number): { url: string; maxZoom: number } {
  return { url: `${ESRI_TILES}/${service}/MapServer/tile/{z}/{y}/{x}`, maxZoom };
}

export type BaseMapKey = keyof typeof baseMapTiles | 'None';

export const baseMapLabels: Record<BaseMapKey, string> = {
  None:            'Ingen',
  LightGray:       'Grå (utan etiketter)',
  LightGrayLabels: 'Grå (med etiketter)',
  Satellite:       'Satellit',
};
