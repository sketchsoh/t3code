import * as Schema from "effect/Schema";
import { useEffect, useState } from "react";
import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";

const City = Schema.Struct({
  name: Schema.String,
  admin1: Schema.optional(Schema.String),
  country: Schema.optional(Schema.String),
  latitude: Schema.Finite,
  longitude: Schema.Finite,
});
export type WeatherCity = typeof City.Type;
const Conditions = Schema.Literals(["clear", "cloudy", "rain", "snow"]);
export type Weather = typeof Conditions.Type;
const Preference = Schema.Struct({ manual: Conditions, city: Schema.NullOr(City) });
const initial: typeof Preference.Type = { manual: "clear", city: null };

const decodeCities = Schema.decodeUnknownSync(
  Schema.Struct({ results: Schema.optional(Schema.Array(City)) }),
);
const decodeGeoNamesCities = Schema.decodeUnknownSync(
  Schema.Struct({
    results: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        cou_name_en: Schema.NullOr(Schema.String),
        coordinates: Schema.Struct({ lat: Schema.Finite, lon: Schema.Finite }),
      }),
    ),
  }),
);
const decodeWeather = Schema.decodeUnknownSync(
  Schema.Struct({ current: Schema.Struct({ weather_code: Schema.Finite }) }),
);
const MetSummary = Schema.Struct({ summary: Schema.Struct({ symbol_code: Schema.String }) });
const decodeMetWeather = Schema.decodeUnknownSync(
  Schema.Struct({
    properties: Schema.Struct({
      timeseries: Schema.Array(
        Schema.Struct({
          data: Schema.Struct({
            next_1_hours: Schema.optional(MetSummary),
            next_6_hours: Schema.optional(MetSummary),
          }),
        }),
      ),
    }),
  }),
);

async function request(url: URL, signal: AbortSignal) {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("Weather service unavailable");
  return response.json() as Promise<unknown>;
}

async function findGeoNamesCities(
  name: string,
  signal: AbortSignal,
): Promise<readonly WeatherCity[]> {
  const sanitized = name.replace(/["\\]/g, " ").trim();
  if (!sanitized) return [];
  const url = new URL(
    "https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/geonames-all-cities-with-a-population-1000/records",
  );
  url.searchParams.set("select", "name,cou_name_en,coordinates");
  url.searchParams.set("limit", "4");
  url.searchParams.set("order_by", "population DESC");
  url.searchParams.set("where", `search(name, "${sanitized}")`);
  return decodeGeoNamesCities(await request(url, signal)).results.map((city) => ({
    name: city.name,
    ...(city.cou_name_en ? { country: city.cou_name_en } : {}),
    latitude: city.coordinates.lat,
    longitude: city.coordinates.lon,
  }));
}

export async function findWeatherCities(name: string, signal: AbortSignal) {
  // Electron strips Origin on outbound main-window requests, and Open-Meteo omits ACAO without Origin.
  if (isElectron) return findGeoNamesCities(name, signal);
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", name);
  url.searchParams.set("count", "4");
  try {
    return decodeCities(await request(url, signal)).results ?? [];
  } catch (error) {
    if (signal.aborted) throw error;
    return findGeoNamesCities(name, signal);
  }
}

function condition(code: number): Weather {
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 51) return "rain";
  return code >= 2 ? "cloudy" : "clear";
}

function metCondition(symbol: string): Weather {
  if (symbol.includes("snow") || symbol.includes("sleet")) return "snow";
  if (symbol.includes("rain") || symbol.includes("drizzle") || symbol.includes("thunder")) {
    return "rain";
  }
  if (symbol.startsWith("clearsky") || symbol.startsWith("fair")) return "clear";
  return "cloudy";
}

async function fetchMetWeatherCondition(
  latitude: number,
  longitude: number,
  signal: AbortSignal,
  cause?: unknown,
): Promise<Weather> {
  const fallbackUrl = new URL("https://api.met.no/weatherapi/locationforecast/2.0/compact");
  fallbackUrl.searchParams.set("lat", latitude.toFixed(4));
  fallbackUrl.searchParams.set("lon", longitude.toFixed(4));
  const data = decodeMetWeather(await request(fallbackUrl, signal));
  const entry = data.properties.timeseries[0]?.data;
  const symbol =
    entry?.next_1_hours?.summary.symbol_code ?? entry?.next_6_hours?.summary.symbol_code;
  if (!symbol) throw new Error("Weather service unavailable", cause ? { cause } : undefined);
  return metCondition(symbol);
}

async function fetchWeatherCondition(
  latitude: number,
  longitude: number,
  signal: AbortSignal,
): Promise<Weather> {
  if (isElectron) return fetchMetWeatherCondition(latitude, longitude, signal);
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set("current", "weather_code");
  try {
    return condition(decodeWeather(await request(url, signal)).current.weather_code);
  } catch (error) {
    if (signal.aborted) throw error;
    return fetchMetWeatherCondition(latitude, longitude, signal, error);
  }
}

interface Reading {
  key: string;
  weather: Weather | null;
  attempt?: string;
  retryAfter?: number;
}

const FAILURE_BACKOFF_MS = 30_000;
let cached: Reading | null = null;

export function useMeridianWeather(minute: string) {
  const [preference, setPreference] = useLocalStorage(
    "dern.meridian.weather.v1",
    initial,
    Preference,
  );
  const { city, manual } = preference;
  const latitude = city?.latitude;
  const longitude = city?.longitude;
  const key = city ? [latitude, longitude, minute.slice(0, 15)].join("/") : null;
  const [reading, setReading] = useState<Reading | null>(() => cached);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep the forecast request scoped to the selected city and ten-minute interval.
  useEffect(() => {
    if (key === null || latitude === undefined || longitude === undefined) return;
    if (
      cached?.key === key &&
      (cached.weather !== null ||
        cached.attempt === minute ||
        (cached.retryAfter !== undefined && Date.now() < cached.retryAfter))
    ) {
      return;
    }
    const controller = new AbortController();
    const finish = (weather: Weather | null) => {
      if (controller.signal.aborted) return;
      cached =
        weather === null
          ? { key, weather: null, attempt: minute, retryAfter: Date.now() + FAILURE_BACKOFF_MS }
          : { key, weather };
      setReading(cached);
    };
    void fetchWeatherCondition(latitude, longitude, controller.signal)
      .then((weather) => finish(weather))
      .catch(() => finish(null));
    return () => controller.abort();
  }, [key, latitude, longitude, minute]);
  const current = reading?.key === key ? reading : cached?.key === key ? cached : null;
  return {
    city,
    manual,
    weather: current?.weather ?? manual,
    unavailable: current?.weather === null,
    setPreference,
  };
}
