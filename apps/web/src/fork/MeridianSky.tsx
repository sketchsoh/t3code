import { useState, useRef, useEffect } from "react";
import { useGT } from "gt-react";
import {
  ChevronDownIcon,
  CloudIcon,
  CloudRainIcon,
  MoonIcon,
  SnowflakeIcon,
  SunIcon,
} from "lucide-react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { MeridianLandscape } from "./MeridianLandscape";
import { findWeatherCities, useMeridianWeather, type WeatherCity } from "./meridianWeather";

function CitySearch({ onSelect }: { onSelect: (city: WeatherCity) => void }) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [cities, setCities] = useState<readonly WeatherCity[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "empty" | "failed">("idle");
  const pending = useRef<AbortController | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Cancel city lookup when the picker closes.
  useEffect(() => () => pending.current?.abort(), []);
  const search = async () => {
    const name = query.trim();
    if (!name) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setStatus("loading");
    setCities([]);
    try {
      const results = await findWeatherCities(name, controller.signal);
      if (controller.signal.aborted) return;
      setCities(results);
      setStatus(results.length ? "idle" : "empty");
    } catch {
      if (!controller.signal.aborted) setStatus("failed");
    }
  };
  return (
    <>
      <p className="text-xs text-muted-foreground">{gt`Search sends the city to Open-Meteo or OpenDataSoft. Choose a result to save it on this device and use live weather from Open-Meteo or MET Norway.`}</p>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <Input
          aria-label={gt`City`}
          placeholder={gt`City`}
          value={query}
          onChange={(event) => {
            pending.current?.abort();
            setQuery(event.target.value);
            setCities([]);
            setStatus("idle");
          }}
        />
        <Button
          type="submit"
          size="sm"
          disabled={!query.trim() || status === "loading"}
        >{gt`Search`}</Button>
      </form>
      {status === "empty" || status === "failed" ? (
        <p role="status" className="text-sm">
          {status === "empty"
            ? gt`No cities found.`
            : gt`Weather unavailable. Choose a scene manually.`}
        </p>
      ) : null}
      {cities.map((city) => (
        <Button
          key={city.latitude + "," + city.longitude}
          variant="ghost"
          size="sm"
          onClick={() => onSelect(city)}
        >
          <span className="truncate">
            {[city.name, city.admin1, city.country].filter(Boolean).join(", ")}
          </span>
        </Button>
      ))}
    </>
  );
}
const ticks = Array.from({ length: 61 }, (_, index) => {
  const major = index % 5 === 0;
  return (
    <path
      key={index}
      d={`M${10 + index * 5} ${major ? 4 : 10}V15`}
      opacity={1 - Math.abs(index - 30) / 36}
    />
  );
});

export function MeridianSky() {
  const gt = useGT();
  const locale = useFormattingLocale();
  const minute = useNowMinute();
  const date = new Date(`${minute}:00Z`);
  const hour = date.getHours();
  const period = hour < 5 || hour >= 20 ? "night" : hour < 8 ? "dawn" : hour < 17 ? "day" : "dusk";
  const { city, manual, weather, unavailable, setPreference } = useMeridianWeather(minute);
  const [open, setOpen] = useState(false);
  const labels = { clear: gt`Clear`, cloudy: gt`Cloudy`, rain: gt`Rain`, snow: gt`Snow` };
  const icons = {
    clear: period === "night" || period === "dusk" ? MoonIcon : SunIcon,
    cloudy: CloudIcon,
    rain: CloudRainIcon,
    snow: SnowflakeIcon,
  };
  const Icon = icons[weather];
  return (
    <div className="relative flex min-h-0 shrink-0 basis-[max(0px,calc(50%-5rem))] flex-col items-center justify-center pb-10 [@media(max-height:38rem)]:pb-5 [@media(max-height:36rem)]:basis-24">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-(--chat-header-height) -bottom-3"
      >
        <MeridianLandscape period={period} weather={weather} />
      </div>
      <div className="relative flex select-none flex-col items-center gap-1 text-white">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-mono tracking-wide">
            {date.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })}
          </span>
          <span aria-hidden className="h-3 w-px bg-white/35" />
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
              render={<Button variant="overlay" size="xs-pill" className="pointer-events-auto" />}
            >
              <Icon />
              {labels[weather]}
              <ChevronDownIcon />
            </PopoverTrigger>
            <PopoverPopup width="md" aria-label={gt`Weather`}>
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-1">
                  {(["clear", "cloudy", "rain", "snow"] as const).map((value) => (
                    <Button
                      key={value}
                      size="compact"
                      variant={!city && manual === value ? "secondary" : "ghost"}
                      aria-pressed={!city && manual === value}
                      onClick={() => {
                        setPreference({ manual: value, city: null });
                        setOpen(false);
                      }}
                    >
                      {labels[value]}
                    </Button>
                  ))}
                </div>
                {city ? (
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate">{city.name}</span>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => setPreference({ manual, city: null })}
                    >{gt`Turn off live weather`}</Button>
                  </div>
                ) : null}
                {unavailable ? (
                  <p className="text-xs text-muted-foreground">{gt`Live weather unavailable. Showing your manual scene.`}</p>
                ) : null}
                <CitySearch
                  onSelect={(location) => {
                    setPreference({ manual, city: location });
                    setOpen(false);
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  {gt`Weather by Open-Meteo / MET Norway. City search by Open-Meteo / OpenDataSoft.`}
                </p>
              </div>
            </PopoverPopup>
          </Popover>
        </div>
        <time
          dateTime={date.toISOString()}
          className="font-light text-8xl leading-none tracking-tighter tabular-nums [@media(max-height:52rem)]:text-7xl [@media(max-height:42rem)]:text-5xl [@media(max-height:36rem)]:hidden"
        >
          {new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" })
            .formatToParts(date)
            .map((part) =>
              part.type === "literal" && part.value.trim() === ":" ? (
                <span key={`${part.type}-${part.value}`} className="mx-1 text-white/65">
                  {part.value}
                </span>
              ) : part.type === "dayPeriod" ? (
                <span
                  key={`${part.type}-${part.value}`}
                  className="text-3xl font-normal tracking-normal text-white/75"
                >
                  {part.value}
                </span>
              ) : (
                part.value
              ),
            )}
        </time>
        <svg
          aria-hidden
          className="mt-1 h-6 w-80 max-w-full text-white/65 [@media(max-height:42rem)]:hidden"
          viewBox="0 0 320 24"
        >
          <g stroke="currentColor">{ticks}</g>
          <path d="M157 19h6l-3 4Z" fill="currentColor" />
        </svg>
      </div>
    </div>
  );
}
