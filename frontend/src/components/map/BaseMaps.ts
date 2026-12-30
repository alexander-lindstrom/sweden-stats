// Esri's free imagery service. No key needed; attribution is the only condition.
// The map's own background is flat (sea, neighbouring land), so this is the one
// optional picture of what is actually on the ground.
const ESRI_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services';
export const ESRI_ATTRIBUTION = 'Esri, Maxar, Earthstar Geographics, and the GIS User Community';

/** Each base map is a stack of raster tile sets, drawn bottom to top. */
export const baseMapTiles: Record<'Satellite', { url: string; maxZoom: number }[]> = {
  Satellite: [
    { url: `${ESRI_TILES}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, maxZoom: 19 },
  ],
};

export type BaseMapKey = keyof typeof baseMapTiles | 'None';

/** How much of the data colour stays when the imagery is switched on, so that it shows through. */
export const FILL_OVER_IMAGERY = 0.6;
