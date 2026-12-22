import { expect, test } from "@playwright/test";

test("phone: no sideways scroll on the main screens and filters open in a sheet", async ({ page }) => {
  for (const path of ["/", "/buscar", "/buscar?vista=mapa", "/guia", "/oportunidades", "/bairros", "/comparar", "/meus-imoveis", "/agenda", "/importar", "/favoritos", "/admin", "/admin/fontes", "/admin/perfil", "/admin/locais"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
  await page.goto("/buscar");
  await page.getByRole("button", { name: /Filtros/ }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("phone: five items in the bottom bar and everything else under Mais", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Principal (celular)" }).getByRole("link")).toHaveCount(5);
  await page.getByRole("button", { name: "Mais páginas" }).click();
  for (const n of ["Importar", "Oportunidades", "Bairros", "Guia", "Buscas salvas"]) await expect(page.getByRole("menuitem", { name: n })).toBeVisible();
});
