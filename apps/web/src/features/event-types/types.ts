import type { Location } from "@/lib/location";

export type EventTypeHost = {
  id: string;
  name: string;
  image: string | null;
};

export type EventTypeDTO = {
  id: string;
  name: string;
  duration: number;
  capacity: number | null;
  description: string | null;
  location: Location | null;
  /** Null, as is the host, while nobody is assigned to it. */
  hostId: string | null;
  host: EventTypeHost | null;
  spaceId: string;
  createdAt: Date;
  updatedAt: Date;
};
