import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

// Free map tiles: OpenStreetMap streets and Esri satellite imagery (no API key needed).
const streets = () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
})
const satellite = () => L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  { maxZoom: 19, attribution: 'Imagery &copy; Esri' },
)

const pinIcon = L.divIcon({
  className: 'map-pin',
  html: '<div class="map-pin-head"></div>',
  iconSize: [28, 40],
  iconAnchor: [14, 40],
})

const DEFAULT_VIEW = { center: [20.6, 78.9], zoom: 4 }

// Map where admins drop / drag a pin for the workshop. `pin` is { lat, lng } or null.
export default function LocationMap({ pin, radius, onPick }) {
  const el = useRef(null)
  const map = useRef(null)
  const marker = useRef(null)
  const circle = useRef(null)
  const pickRef = useRef(onPick)
  pickRef.current = onPick

  useEffect(() => {
    const m = L.map(el.current, { zoomControl: true, attributionControl: true })
    const sat = satellite()
    sat.addTo(m)
    L.control.layers({ Satellite: sat, Map: streets() }, null, { position: 'topright' }).addTo(m)

    if (pin) m.setView([pin.lat, pin.lng], 17)
    else m.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom)

    m.on('click', (e) => pickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }))
    map.current = m
    // The card may still be laying out when the map mounts.
    const t = setTimeout(() => m.invalidateSize(), 200)
    return () => { clearTimeout(t); m.remove(); map.current = null; marker.current = null; circle.current = null }
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m) return
    if (!pin) return
    const at = [pin.lat, pin.lng]
    if (!marker.current) {
      marker.current = L.marker(at, { icon: pinIcon, draggable: true }).addTo(m)
      marker.current.on('dragend', () => {
        const p = marker.current.getLatLng()
        pickRef.current({ lat: p.lat, lng: p.lng })
      })
      circle.current = L.circle(at, { radius, color: '#e10600', weight: 2, fillOpacity: 0.12 }).addTo(m)
      if (m.getZoom() < 15) m.setView(at, 17)
    } else {
      marker.current.setLatLng(at)
      circle.current.setLatLng(at)
      if (!m.getBounds().contains(at)) m.panTo(at)
    }
  }, [pin?.lat, pin?.lng])

  useEffect(() => {
    circle.current?.setRadius(radius)
  }, [radius])

  return <div ref={el} className="map" />
}
