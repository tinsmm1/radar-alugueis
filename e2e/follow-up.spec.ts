import { expect, test } from "@playwright/test";

test("evaluation, price target, follow-up on favourites and notifications", async ({ page }) => {
  await page.goto("/buscar?fontes=planilha");
  await page.locator("article", { hasText: "Apartamento real de teste" }).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/imovel\/\d+$/);
  // Critical evaluation with its parts and an honest note.
  const evaluation = page.locator("#avaliacao");
  await expect(evaluation).toContainText("Pontos fortes");
  await expect(evaluation).toContainText("Pontos de atenção");
  await expect(evaluation).toContainText("Preço frente a parecidos");
  await expect(evaluation).toContainText("Não é avaliação imobiliária");
  await expect(evaluation).toContainText("Localização");
  await expect(page.locator("#a-pe")).toBeVisible();
  // A target above the current price is reached at once.
  await page.getByLabel(/Preço-alvo/).fill("490000");
  await page.getByRole("button", { name: "Acompanhar" }).click();
  await expect(page.getByText("O preço já está no seu alvo")).toBeVisible();
  await expect(page.getByText(/Alvo atual: R\$\s?490\.000/)).toBeVisible();
  // Links to the other tools open the search.
  await expect(page.getByRole("link", { name: /Imóveis parecidos até 10% mais caros/ })).toHaveAttribute("href", /^\/buscar\?/);
  await page.goto("/favoritos");
  await expect(page.getByText("Preços que você acompanha (1)")).toBeVisible();
  await page.goto("/notificacoes");
  await expect(page.getByText("Preço-alvo atingido").first()).toBeVisible();
  await expect(page.getByText(/seu alvo: R\$\s?490\.000/).first()).toBeVisible();
});

test("best places and offers, best-evaluated opportunities saved as an alert", async ({ page }) => {
  await page.goto("/bairros");
  await expect(page.getByText("Melhores locais")).toBeVisible();
  await expect(page.getByText("Melhores ofertas")).toBeVisible();
  await page.goto("/oportunidades");
  await expect(page.getByRole("link", { name: /Melhores avaliados/ })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Criar alerta para esta categoria" }).click();
  await expect(page.getByRole("dialog")).toContainText("avaliação B ou melhor");
  await page.getByRole("dialog").getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Busca salva")).toBeVisible();
  await page.goto("/buscas");
  await expect(page.getByText(/avaliação B ou melhor/).first()).toBeVisible();
});

test("the search sorts by evaluation", async ({ page }) => {
  await page.goto("/buscar?ordem=melhor_avaliacao");
  await expect(page.locator("article").first()).toContainText(/[A-E]·\s?\d+/);
});
