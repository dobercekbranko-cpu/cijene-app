export interface Position {
  lat: number
  lon: number
}

/** Ask the device where it is. Call only when the person presses a button for it; the error is a Croatian sentence. */
export function askPosition(): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Ovaj uređaj ne daje lokaciju. Upišite mjesto ili odaberite na karti.'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? 'Pristup lokaciji je odbijen. Dopustite ga u postavkama uređaja ili upišite mjesto.'
              : 'Lokacija trenutno nije dostupna. Upišite mjesto ili odaberite na karti.',
          ),
        ),
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 5 * 60 * 1000 },
    )
  })
}
