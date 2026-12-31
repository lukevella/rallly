export type DateOption = {
  type: "date";
  date: string;
};

export type TimeOption = {
  type: "timeSlot";
  start: string;
  end: string;
};

export type DateTimeOption = DateOption | TimeOption;

export interface DateTimePickerProps {
  title?: string;
  options: DateTimeOption[];
  date?: Date;
  onNavigate: (date: Date) => void;
  onChange: (options: DateTimeOption[]) => void;
  duration: number;
  onChangeDuration: (duration: number) => void;
  /** Wall time the week view opens at, instead of the earliest option's. */
  scrollToTime?: string;
  /** Opens the week view on an option. */
  onShowInWeekView?: (option: TimeOption) => void;
  /** The poll's zone, when its times convert; undefined for floating polls. */
  timeZone?: string;
}
