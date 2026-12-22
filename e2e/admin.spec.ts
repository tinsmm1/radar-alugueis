import { expect, test } from "@playwright/test";

test("sources: portals pending with their assessment; CSV import appears in the search", async ({ page }) => {
  await page.goto("/admin/fontes");
  await expect(page.getByText("QuintoAndar").first()).toBeVisible();
  await expect(page.getByText("Bloqueado pelos termos").first()).toBeVisible();
  await expect(page.getByText("Pendente").first()).toBeVisible();
  await page.goto("/admin/importar");
  const csv = "id;link;titulo;tipo;preco_venda;condominio;iptu;iptu_periodo;outras_taxas;area_m2;quartos;suites;banheiros;vagas;caracteristicas;anunciante;anunciante_nome;fotos;rua;numero;bairro;cidade;cep;latitude;longitude;descricao\n" +
    "csv-1;https://example.com/csv-1;Cobertura importada por planilha;cobertura;530.000;250;;;;98;3;0;1;2;mobiliado;proprietario;;;Rua Planilha;10;Bairro Teste 03;Belo Horizonte;;-19.955;-43.94;Teste\n";
  await page.getByLabel("Planilha CSV").setInputFiles({ name: "anuncios.csv", mimeType: "text/csv", buffer: Buffer.from(csv, "utf8") });
  await page.getByRole("button", { name: /Importar|Enviar/ }).first().click();
  await expect(page.getByText(/1 anúncios? importados?/)).toBeVisible({ timeout: 30_000 });
  await page.goto("/buscar?q=cobertura%20importada&naRegiao=0");
  const card = page.locator("article", { hasText: "Cobertura importada por planilha" });
  await expect(card).toBeVisible();
  // Condo known, IPTU unknown → said so, never zero.
  await expect(card).toContainText("R$ 530.000");
  await expect(card).toContainText("IPTU não inf.");
});

test("runs and layers are monitored", async ({ page }) => {
  await page.goto("/admin/camadas");
  await expect(page.getByText("Fixture de teste E2E").first()).toBeVisible();
  await page.goto("/admin/execucoes");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
