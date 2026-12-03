"use client";

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  useComboboxAnchor,
} from "@rallly/ui/combobox";
import { InputGroupAddon } from "@rallly/ui/input-group";
import { SearchIcon } from "lucide-react";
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

export function CityPicker({
  labels,
  onSelect,
  onDismiss,
}: {
  labels: { searchCities: string; noCities: string };
  onSelect: (city: City) => void;
  onDismiss: () => void;
}) {
  const anchorRef = useComboboxAnchor();
  return (
    <Combobox
      items={cities}
      value={null}
      defaultOpen
      onValueChange={(city) => {
        if (city) {
          onSelect(city);
        }
      }}
      onOpenChange={(open, { reason }) => {
        if (!open && reason !== "item-press") {
          onDismiss();
        }
      }}
      itemToStringLabel={(city: City | null) => city?.name ?? ""}
      filter={(city: City | null, query: string) =>
        !!city && matches(city, query)
      }
      autoHighlight
    >
      <div ref={anchorRef}>
        <ComboboxInput
          autoFocus
          placeholder={labels.searchCities}
          aria-label={labels.searchCities}
        >
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
        </ComboboxInput>
      </div>
      <ComboboxContent align="start" anchor={anchorRef.current}>
        <ComboboxEmpty>{labels.noCities}</ComboboxEmpty>
        <ComboboxList>
          {(city: City, index: number) => (
            <ComboboxItem key={city.id} value={city} index={index}>
              <span className="min-w-0 flex-1 truncate">{city.name}</span>
              <span className="truncate text-muted-foreground text-xs">
                {city.country}
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
