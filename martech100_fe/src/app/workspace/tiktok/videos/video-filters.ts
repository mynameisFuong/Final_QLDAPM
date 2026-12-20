type Filters = {
  account: string;
  contentType: string;
  sourceType: string;
  period: "all" | "7" | "30" | "90" | "custom";
  from: string;
  to: string;
  minViews: string;
  sort: string;
};
const defaults: Filters = {
  account: "all",
  contentType: "all",
  sourceType: "all",
  period: "all",
  from: "",
  to: "",
  minViews: "0",
  sort: "newest",
};
const names: Record<keyof Filters, string> = {
  account: "channel",
  contentType: "type",
  sourceType: "source",
  period: "period",
  from: "from",
  to: "to",
  minViews: "minViews",
  sort: "sort",
};
export const videoFiltersCodec = {
  read(params: URLSearchParams): Filters {
    const value = { ...defaults };
    for (const field of Object.keys(names) as (keyof Filters)[]) {
      const raw = params.get(names[field]) ?? params.get(`f.${field}`);
      if (raw !== null) (value as Record<string, string>)[field] = raw;
    }
    value.contentType =
      (
        {
          video: "VIDEO",
          photo: "PHOTO",
          VIDEO: "VIDEO",
          PHOTO: "PHOTO",
        } as Record<string, string>
      )[value.contentType] ?? "all";
    if (!["all", "POST", "STORY"].includes(value.sourceType))
      value.sourceType = "all";
    if (!["all", "7", "30", "90", "custom"].includes(value.period))
      value.period = "all";
    if (
      ![
        "newest",
        "oldest",
        "views",
        "engagement",
        "likes",
        "comments",
        "shares",
      ].includes(value.sort)
    )
      value.sort = "newest";
    if (
      !/^\d+$/.test(value.minViews) ||
      !Number.isSafeInteger(Number(value.minViews))
    )
      value.minViews = "0";
    return value;
  },
  write(params: URLSearchParams, _key: string, value: Filters) {
    for (const field of Object.keys(names) as (keyof Filters)[]) {
      params.delete(`f.${field}`);
      params.delete(names[field]);
      if (
        value[field] !== defaults[field] &&
        (!(field === "from" || field === "to") || value.period === "custom")
      )
        params.set(
          names[field],
          field === "contentType" ? value[field].toLowerCase() : value[field],
        );
    }
  },
};
