export interface WeatherInfo {
  tempC: number;
  weatherCode: number;
  isDay: boolean;
  windKmh: number;
  rainProbPct: number;
  sunrise?: string;
  sunset?: string;
  fetchedAt: number;
}

export async function fetchWeather(lat: number, lng: number): Promise<WeatherInfo> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
    `&current=temperature_2m,weather_code,is_day,wind_speed_10m` +
    `&daily=sunrise,sunset,precipitation_probability_max&timezone=auto&forecast_days=1`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Weather timeout')), 8000);
  let resp: Response;
  try {
    resp = await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
  if (!resp.ok) throw new Error(`Open-Meteo error ${resp.status}`);
  const data = (await resp.json()) as {
    current: {
      temperature_2m: number;
      weather_code: number;
      is_day: number;
      wind_speed_10m: number;
    };
    daily?: {
      sunrise?: string[];
      sunset?: string[];
      precipitation_probability_max?: number[];
    };
  };

  return {
    tempC: Math.round(data.current.temperature_2m),
    weatherCode: data.current.weather_code,
    isDay: data.current.is_day === 1,
    windKmh: Math.round(data.current.wind_speed_10m),
    rainProbPct: data.daily?.precipitation_probability_max?.[0] ?? 0,
    sunrise: data.daily?.sunrise?.[0],
    sunset: data.daily?.sunset?.[0],
    fetchedAt: Date.now(),
  };
}

export function describeWeatherCode(code: number, lang: 'th' | 'en'): string {
  if (code === 0) return lang === 'th' ? 'ท้องฟ้าแจ่มใส' : 'Clear sky';
  if (code <= 3) return lang === 'th' ? 'มีเมฆบางส่วน' : 'Partly cloudy';
  if (code <= 48) return lang === 'th' ? 'มีหมอก' : 'Foggy';
  if (code <= 67) return lang === 'th' ? 'ฝนตก' : 'Rain';
  if (code <= 77) return lang === 'th' ? 'ฝน/ลูกเห็บ' : 'Precipitation';
  if (code <= 82) return lang === 'th' ? 'ฝนตกหนัก' : 'Showers';
  return lang === 'th' ? 'พายุฝนฟ้าคะนอง' : 'Thunderstorm';
}
