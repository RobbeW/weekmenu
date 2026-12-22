import catalogueJson from '../../data/catalogue.json';
import ingredientsJson from '../../data/ingredients.json';
import profileJson from '../../data/profile.json';
import seasoningJson from '../../data/seasoning.json';
import { season, type Seasoning } from '../domain/seasoning';
import { validateCatalogue } from '../domain/catalogue';
import type { EngineContext } from '../domain/recommend';
import type { Catalogue, Profile, Recipe, TaxonomyEntry } from '../domain/types';

const personalData = import.meta.glob<unknown>(['../../data/personal/catalogue.json', '../../data/personal/ingredients.json', '../../data/personal/seasoning.json', '../../data/personal/images.json'], {
  eager: true, import: 'default',
});

export function buildEngine({ personal = true } = {}): { ctx: EngineContext; catalogue: Catalogue } {
  const personalCatalogue = personal ? personalData['../../data/personal/catalogue.json'] : undefined;
  const personalTaxonomy = personalCatalogue ? personalData['../../data/personal/ingredients.json'] : undefined;
  const taxonomyList = ((personalTaxonomy ?? ingredientsJson) as { ingredients: TaxonomyEntry[] }).ingredients;
  const input = personalCatalogue ?? catalogueJson;
  const result = validateCatalogue(input, taxonomyList);
  if (!result.ok) {
    console.error('Catalogue validation failed', result.error);
    throw new Error('De receptenlijst is ongeldig.');
  }
  const taxonomy = new Map(taxonomyList.map(t => [t.id, t]));
  const extra = personalCatalogue ? personalData['../../data/personal/seasoning.json'] : undefined;
  const rules = { ...seasoningJson, ...extra as Record<string, Seasoning> } as Record<string, Seasoning>;
  // Photos for local use only: the public catalogue has none, a local file adds them by recipe id.
  const photos = (personal ? personalData['../../data/personal/images.json'] ?? {} : {}) as Record<string, Recipe['image']>;
  const spicy = profileJson.spice_preference === 'spicy';
  const catalogue = {
    ...result.value,
    recipes: result.value.recipes.map(r => {
      const recipe = photos[r.id] ? { ...r, image: photos[r.id]! } : r;
      return spicy ? season(recipe, rules[r.id], taxonomy) : recipe;
    }),
  };
  const checked = validateCatalogue(catalogue, taxonomyList);
  if (!checked.ok) throw new Error('Controleer de kruiden en hoeveelheden in de receptenlijst.');
  return {
    catalogue,
    ctx: {
      recipes: new Map(catalogue.recipes.map((r) => [r.id, r])),
      list: catalogue.recipes,
      taxonomy,
      profile: profileJson as Profile,
    },
  };
}
