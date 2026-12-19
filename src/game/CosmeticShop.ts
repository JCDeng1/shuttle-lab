import { PlayerAppearance } from './CareerSystem';

export type CosmeticCategory = 'jersey' | 'racket' | 'shoe' | 'headband';

export interface CosmeticItem {
  id: string;
  category: CosmeticCategory;
  nameZh: string;
  colorHex: string;
  priceCoins: number;
}

export const COSMETIC_CATEGORY_LABELS: Record<CosmeticCategory, string> = {
  jersey: '球衣',
  racket: '球拍',
  shoe: '鞋子',
  headband: '頭帶',
};

export const COSMETIC_ITEMS: CosmeticItem[] = [
  // Jersey (4)
  { id: 'jersey_white', category: 'jersey', nameZh: '極白經典', colorHex: '#f8fafc', priceCoins: 0 },
  { id: 'jersey_azure', category: 'jersey', nameZh: '蔚藍疾風', colorHex: '#0ea5e9', priceCoins: 80 },
  { id: 'jersey_emerald', category: 'jersey', nameZh: '翡翠戰袍', colorHex: '#10b981', priceCoins: 110 },
  { id: 'jersey_amber', category: 'jersey', nameZh: '琥珀金輝', colorHex: '#f59e0b', priceCoins: 150 },
  // Racket (4)
  { id: 'racket_obsidian', category: 'racket', nameZh: '曜黑碳纖', colorHex: '#0f172a', priceCoins: 0 },
  { id: 'racket_crimson', category: 'racket', nameZh: '赤焰拍框', colorHex: '#dc2626', priceCoins: 70 },
  { id: 'racket_cyan', category: 'racket', nameZh: '冰藍雷射', colorHex: '#06b6d4', priceCoins: 95 },
  { id: 'racket_gold', category: 'racket', nameZh: '輝金限量', colorHex: '#eab308', priceCoins: 140 },
  // Shoes (4)
  { id: 'shoe_cobalt', category: 'shoe', nameZh: '鈷藍戰靴', colorHex: '#2563eb', priceCoins: 0 },
  { id: 'shoe_mint', category: 'shoe', nameZh: '薄荷飛躍', colorHex: '#34d399', priceCoins: 65 },
  { id: 'shoe_coral', category: 'shoe', nameZh: '珊瑚衝刺', colorHex: '#f43f5e', priceCoins: 85 },
  { id: 'shoe_violet', category: 'shoe', nameZh: '紫電靈步', colorHex: '#8b5cf6', priceCoins: 120 },
  // Headband (4)
  { id: 'headband_blue', category: 'headband', nameZh: '海藍頭帶', colorHex: '#2563eb', priceCoins: 0 },
  { id: 'headband_lime', category: 'headband', nameZh: '螢綠疾帶', colorHex: '#84cc16', priceCoins: 45 },
  { id: 'headband_pink', category: 'headband', nameZh: '晴櫻粉帶', colorHex: '#ec4899', priceCoins: 60 },
  { id: 'headband_gold', category: 'headband', nameZh: '榮耀金帶', colorHex: '#facc15', priceCoins: 90 },
];

export const DEFAULT_OWNED_COSMETICS: string[] = [
  'jersey_white',
  'racket_obsidian',
  'shoe_cobalt',
  'headband_blue',
];

export function purchaseCosmetic(
  coins: number,
  owned: string[],
  itemId: string
): { ok: boolean; coins: number; owned: string[]; error?: string } {
  const item = COSMETIC_ITEMS.find((i) => i.id === itemId);
  if (!item) return { ok: false, coins, owned, error: '找不到商品' };
  if (owned.includes(itemId)) return { ok: true, coins, owned };
  if (coins < item.priceCoins) {
    return { ok: false, coins, owned, error: '金幣不足' };
  }
  return {
    ok: true,
    coins: coins - item.priceCoins,
    owned: [...owned, itemId],
  };
}

export function equipCosmetic(
  appearance: PlayerAppearance,
  owned: string[],
  itemId: string
): { ok: boolean; appearance: PlayerAppearance } {
  const item = COSMETIC_ITEMS.find((i) => i.id === itemId);
  if (!item || !owned.includes(itemId)) {
    return { ok: false, appearance };
  }
  const next: PlayerAppearance = { ...appearance };
  if (item.category === 'jersey') next.jerseyHex = item.colorHex;
  else if (item.category === 'racket') next.racketHex = item.colorHex;
  else if (item.category === 'shoe') next.shoeHex = item.colorHex;
  else if (item.category === 'headband') next.headbandHex = item.colorHex;
  return { ok: true, appearance: next };
}
