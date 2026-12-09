import catalogueJson from '../../data/catalogue.json';
import ingredientsJson from '../../data/ingredients.json';
import profileJson from '../../data/profile.json';
import { validateCatalogue } from '../domain/catalogue';
import type { EngineContext } from '../domain/recommend';
import type { Catalogue, Profile, TaxonomyEntry } from '../domain/types';

const personalData = import.meta.glob<unknown>(['../../data/personal/catalogue.json', '../../data/personal/ingredients.json'], {
  eager: true, import: 'default',
});

export function buildEngine({ personal = true } = {}): { ctx: EngineContext; catalogue: Catalogue; demoRecipeIds: ReadonlySet<string> } {
  const personalCatalogue = personal ? personalData['../../data/personal/catalogue.json'] : undefined;
  const personalTaxonomy = personalCatalogue ? personalData['../../data/personal/ingredients.json'] : undefined;
  const taxonomyList = ((personalTaxonomy ?? ingredientsJson) as { ingredients: TaxonomyEntry[] }).ingredients;
  const input = personalCatalogue ?? catalogueJson;
  const result = validateCatalogue(input, taxonomyList);
  if (!result.ok) {
    console.error('Catalogue validation failed', result.error);
    throw new Error('De receptenlijst is ongeldig.');
  }
  const catalogue = result.value;
  const imports = catalogue.recipes.filter((r) => r.provenance.usage_scope === 'personal');
  return {
    catalogue,
    demoRecipeIds: new Set(catalogueJson.demo ? catalogueJson.recipes.map((recipe) => recipe.id) : []),
    ctx: {
      recipes: new Map(catalogue.recipes.map((r) => [r.id, r])),
      // Retain legacy recipe IDs for saved plans while new choices use the personal collection.
      list: imports.length >= 6 ? imports : catalogue.recipes,
      taxonomy: new Map(taxonomyList.map((t) => [t.id, t])),
      profile: profileJson as Profile,
    },
  };
}
