import { useCallback, useEffect, useState } from 'react';

export type WeatherConditionKind = 'clear' | 'cloudy' | 'foggy' | 'rainy';

export interface LiveWeatherState {
  label: string;
  conditionKind: WeatherConditionKind;
  isGpsActive: boolean;
  isLoading: boolean;
  refreshWeather: () => void;
}

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: number;
    weather_code?: number;
  };
}

interface BigDataCloudResponse {
  city?: string;
  locality?: string;
  principalSubdivision?: string;
}

function classifyWmoWeather(code: number): {
  text: string;
  kind: WeatherConditionKind;
} {
  if (code === 0) return { text: 'Clear', kind: 'clear' };
  if (code === 1 || code === 2) return { text: 'Partly Cloudy', kind: 'cloudy' };
  if (code === 3) return { text: 'Cloudy', kind: 'cloudy' };
  if (code === 45 || code === 48) return { text: 'Foggy', kind: 'foggy' };
  if (
    (code >= 51 && code <= 67) ||
    (code >= 80 && code <= 82) ||
    (code >= 95 && code <= 99)
  ) {
    return { text: 'Rainy', kind: 'rainy' };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { text: 'Snowy', kind: 'cloudy' };
  }
  return { text: 'Breezy', kind: 'clear' };
}

export function useLiveWeather(): LiveWeatherState {
  const [label, setLabel] = useState<string>('Locating GPS…');
  const [conditionKind, setConditionKind] = useState<WeatherConditionKind>('foggy');
  const [isGpsActive, setIsGpsActive] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [requestNonce, setRequestNonce] = useState<number>(0);

  const refreshWeather = useCallback(() => {
    setRequestNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const applyFallback = (reasonLabel = '11°C Foggy') => {
      if (cancelled) return;
      setLabel(reasonLabel);
      setConditionKind('foggy');
      setIsGpsActive(false);
      setIsLoading(false);
    };

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      applyFallback('11°C Foggy');
      return () => {
        cancelled = true;
      };
    }

    setIsLoading(true);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (cancelled) return;
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;

        void (async () => {
          try {
            const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
              lat.toFixed(4)
            )}&longitude=${encodeURIComponent(
              lon.toFixed(4)
            )}&current=temperature_2m,weather_code`;

            const geoUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
              lat.toFixed(4)
            )}&longitude=${encodeURIComponent(lon.toFixed(4))}&localityLanguage=en`;

            const [weatherRes, geoRes] = await Promise.all([
              fetch(weatherUrl, { signal: AbortSignal.timeout(7000) }),
              fetch(geoUrl, { signal: AbortSignal.timeout(5000) }).catch(() => null),
            ]);

            if (!weatherRes.ok) {
              applyFallback('11°C Foggy');
              return;
            }

            const weatherJson = (await weatherRes.json()) as OpenMeteoResponse;
            const tempC = weatherJson.current?.temperature_2m;
            const code = weatherJson.current?.weather_code ?? 45;

            if (typeof tempC !== 'number') {
              applyFallback('11°C Foggy');
              return;
            }

            let cityName = '';
            if (geoRes && geoRes.ok) {
              const geoJson = (await geoRes.json()) as BigDataCloudResponse;
              cityName =
                geoJson.city?.trim() ||
                geoJson.locality?.trim() ||
                geoJson.principalSubdivision?.trim() ||
                '';
            }

            if (cancelled) return;
            const classified = classifyWmoWeather(code);
            const rounded = Math.round(tempC);
            setConditionKind(classified.kind);
            setLabel(
              cityName
                ? `${rounded}°C ${classified.text} • ${cityName}`
                : `${rounded}°C ${classified.text}`
            );
            setIsGpsActive(true);
            setIsLoading(false);
          } catch {
            applyFallback('11°C Foggy');
          }
        })();
      },
      () => {
        applyFallback('11°C Foggy');
      },
      {
        enableHighAccuracy: false,
        timeout: 7000,
        maximumAge: 300000,
      }
    );

    return () => {
      cancelled = true;
    };
  }, [requestNonce]);

  return {
    label,
    conditionKind,
    isGpsActive,
    isLoading,
    refreshWeather,
  };
}
