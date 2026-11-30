// Leaflet + OpenStreetMap газрын зургийн туслах функцууд
// Анхны төв: Улаанбаатар
const UB_CENTER = [47.918, 106.917];

function createMap(elementId, center = UB_CENTER, zoom = 12) {
  const map = L.map(elementId).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap',
  }).addTo(map);
  return map;
}
