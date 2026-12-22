import { expect, test } from "@playwright/test";

test("home: news of the region; old search links go to /buscar", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Novos desde ontem" })).toBeVisible();
  await expect(page.locator("article", { hasText: "Apartamento real de teste" })).toBeVisible();
  await page.goto("/?modo=aluguel");
  await expect(page.getByRole("heading", { name: "Seu próximo apartamento" })).toBeVisible();
  await page.goto("/?modo=aluguel&bairros=Sion&aluguelMax=3000&ordem=menor_aluguel");
  await expect(page).toHaveURL(/\/buscar\?bairros=Sion/);
  await expect(page.locator("article", { hasText: "Apartamento real de teste" })).toBeVisible();
});

test("preset: price range, 2+ bedrooms and 2+ spaces as removable chips; Limpar tudo returns to it", async ({ page }) => {
  await page.goto("/buscar");
  await page.getByRole("button", { name: "Remover 2+ vagas" }).click();
  await expect(page).toHaveURL(/vagasMin=0/);
  await page.getByRole("button", { name: "Remover R$ 450.000 a R$ 700.000" }).click();
  await expect(page).toHaveURL(/precoMin=0&precoMax=0|precoMax=0/);
  await page.getByRole("complementary", { name: "Filtros" }).getByRole("button", { name: "Limpar tudo" }).click();
  await expect(page).toHaveURL(/\/buscar$/);
  await expect(page.getByRole("button", { name: "Remover 2+ vagas" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remover 2 quartos só se compensar" })).toBeVisible();
  const three = page.getByRole("button", { name: "Só 3 quartos ou mais" });
  await three.click();
  await expect(page).toHaveURL(/quartosMin=3/);
  await three.click();
  await expect(page).toHaveURL(/\/buscar$/);
  // Remembered when coming back, once removed.
  await page.getByRole("button", { name: "Remover 2+ quartos" }).click();
  await expect(page).toHaveURL(/quartosMin=0/);
  await page.goto("/");
  await page.goto("/buscar");
  await expect(page).toHaveURL(/quartosMin=0/);
  await page.getByRole("button", { name: "Exigir 2+ quartos" }).click();
  await expect(page).toHaveURL(/\/buscar$/);
});

test("purchase only: no rent controls, allowed types and purchase sorts", async ({ page }) => {
  await page.goto("/buscar");
  await expect(page.getByText("Preço médio", { exact: true })).toBeVisible();
  await expect(page.getByText("Preço de venda (R$)", { exact: true })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/alug|rendimento/i);
  const filters = page.getByRole("complementary", { name: "Filtros" });
  for (const t of ["Apartamento", "Cobertura", "Área privativa"]) await expect(filters.getByRole("button", { name: t, exact: true }).first()).toBeVisible();
  for (const t of ["Casa", "Loft", "Kitnet/studio"]) await expect(filters.getByRole("button", { name: t, exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Ordenar por" }).click();
  await expect(page.getByRole("option", { name: "Menor preço por m²", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: /aluguel|rendimento|custo/i })).toHaveCount(0);
});

test("navigation: main menu in order and the rest under Mais", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("navigation", { name: "Principal", exact: true });
  await expect(main.getByRole("link")).toHaveText(["Início", "Meus imóveis", "Agenda", "Buscar", "Comparar", "Importar"]);
  await page.getByRole("button", { name: "Mais páginas" }).click();
  for (const n of ["Oportunidades", "Bairros", "Guia", "Buscas salvas"]) await expect(page.getByRole("menuitem", { name: n })).toBeVisible();
  await page.getByRole("menuitem", { name: "Bairros" }).click();
  await expect(page).toHaveURL(/\/bairros$/);
});

test("cash budget: official fee bracket, estimate outside it, editable", async ({ page }) => {
  await page.goto("/buscar?fontes=planilha");
  await page.locator("article", { hasText: "Apartamento real de teste" }).getByRole("link").first().click();
  const box = page.locator("#custos");
  // R$ 480.000: ITBI 14.400 + 2 × 4.800 (1%, outside the confirmed brackets).
  await expect(box.getByTestId("cash-total")).toHaveText(/504\.000/);
  await expect(box).toContainText("fora das faixas confirmadas");
  await box.getByLabel("Preço negociado (R$)").fill("600000");
  await expect(box.getByTestId("cash-total")).toHaveText(/629\.653/);
  await expect(box).toContainText("tabela de 2026 do TJMG");
  await box.getByLabel("Escritura (R$)").fill("0");
  await expect(box.getByTestId("cash-total")).toHaveText(/623\.827/);
  await box.getByRole("button", { name: "Desfazer mudanças" }).click();
  await expect(box.getByTestId("cash-total")).toHaveText(/504\.000/);
  await expect(page.locator("body")).not.toContainText(/financiamento|SAC|aluguel/);
});

test("robot filters: defaults, and saving keeps them", async ({ page }) => {
  await page.goto("/admin/fontes");
  await expect(page.getByLabel("Preço mínimo (R$)")).toHaveValue("450.000");
  await expect(page.getByLabel("Preço máximo (R$)")).toHaveValue("700.000");
  await expect(page.getByLabel("Vagas (mínimo)")).toHaveValue("2");
  await expect(page.getByLabel("Área mínima (m²)")).toHaveValue("70");
  await expect(page.getByLabel("Quartos (mínimo)")).toHaveValue("2");
  await page.getByLabel("Área mínima (m²)").fill("90");
  await page.getByRole("button", { name: "Salvar filtros" }).click();
  await expect(page.getByText("Filtros salvos").first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Área mínima (m²)")).toHaveValue("90");
  await page.getByRole("button", { name: "Voltar ao padrão" }).click();
  await expect(page.getByLabel("Área mínima (m²)")).toHaveValue("70");
});
