export const M_PER_DEG_LAT = 111320

export function metersPerDegLng(lat) {
  return 111320 * Math.cos((lat * Math.PI) / 180)
}

// Same flat-earth approximation the security rules use (accurate to < 1 m at workshop scale).
export function distanceMeters(a, b) {
  const dy = (a.lat - b.lat) * M_PER_DEG_LAT
  const dx = (a.lng - b.lng) * metersPerDegLng(b.lat)
  return Math.sqrt(dx * dx + dy * dy)
}

export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('This device does not support location.'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Location permission is off. Allow location for TUR Pitlane in your phone settings.'))
        } else if (err.code === err.TIMEOUT) {
          reject(new Error('Could not get your location in time. Try again near a window or door.'))
        } else {
          reject(new Error('Could not get your location. Check that location / GPS is turned on.'))
        }
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  })
}
