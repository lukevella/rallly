"use client";

import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@rallly/ui/command";
import * as React from "react";
import type { City } from "./cities";
import { cities } from "./cities";

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function matches(city: City, query: string) {
  const q = normalize(query.trim());
  return (
    !q ||
    normalize(city.name).includes(q) ||
    normalize(city.country).includes(q)
  );
}

/** Searchable city list, rendered inside the add city popover */
export function CityPicker({
  labels,
  onSelect,
}: {
  labels: { searchCities: string; noCities: string };
  onSelect: (city: City) => void;
}) {
  const [query, setQuery] = React.useState("");
  const items = cities.filter((city) => matches(city, query));

  return (
    <Command shouldFilter={false}>
      <CommandInput
        autoFocus
        value={query}
        onValueChange={setQuery}
        placeholder={labels.searchCities}
        aria-label={labels.searchCities}
      />
      <CommandList className="max-h-72 p-1">
        <CommandEmpty>{labels.noCities}</CommandEmpty>
        {items.map((city) => (
          <CommandItem
            key={city.id}
            value={city.id}
            className="p-2"
            onSelect={() => onSelect(city)}
          >
            <span className="min-w-0 flex-1 truncate">{city.name}</span>
            <span className="truncate text-muted-foreground text-xs">
              {city.country}
            </span>
          </CommandItem>
        ))}
      </CommandList>
    </Command>
  );
}
