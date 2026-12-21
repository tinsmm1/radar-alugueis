import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Radar Apê BH",
    short_name: "Radar Apê",
    description: "Compra de apartamento em Belo Horizonte: anúncios, nota, mapa e análise da localização.",
    start_url: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#007a5a",
    lang: "pt-BR",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
