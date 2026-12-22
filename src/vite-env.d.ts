/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_INFLUX_URL?: string;
  readonly VITE_INFLUX_ORG?: string;
  readonly VITE_INFLUX_TOKEN?: string;
  readonly VITE_INFLUX_BUCKET?: string;
  readonly VITE_INFLUX_MEASUREMENT?: string;
  readonly VITE_FIELD_PM1?: string;
  readonly VITE_FIELD_PM25?: string;
  readonly VITE_FIELD_PM10?: string;
  readonly VITE_FIELD_AQI?: string;
  readonly VITE_FIELD_TEMPERATURE?: string;
  readonly VITE_FIELD_HUMIDITY?: string;
  readonly VITE_FIELD_PRESSURE?: string;
  readonly VITE_SITE_NAME?: string;
  readonly VITE_SITE_ALTITUDE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
