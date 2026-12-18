export type SellerType = 'business' | 'private';

export interface FeeBand {
  upTo: number;
  rate: number;
}

export interface SimpleFee {
  fixed: number;
  rate: number;
}

export interface Config {
  currency: string;
  selling: {
    sellerType: SellerType;
    finalValueFeeRate: number;
    regulatoryOperatingFeeRate: number;
    perOrderFee: number;
    perOrderFeeSmallOrder: number;
    smallOrderThreshold: number;
    vatRate: number;
    postageChargedToBuyer: number;
    outboundPostage: number;
  };
  buying: {
    ebayBuyerProtection: {
      fixed: number;
      bands: FeeBand[];
      assumePrivateWhenUnknown: boolean;
    };
    vintedBuyerFee: SimpleFee;
    facebookBuyerFee: SimpleFee;
    gumtreeBuyerFee: SimpleFee;
  };
  dealRules: {
    minDiscount: number;
    minEbayProfit: number;
    scamDiscount: number;
  };
  benchmarkMaxAgeDays: number;
  tradingAllowance: {
    limit: number;
    taxYearStartMonth: number;
    taxYearStartDay: number;
  };
}

export interface GpuBenchmark {
  id: string;
  kind: 'gpu';
  /** Missing means NVIDIA, as in benchmarks saved before AMD cards were added. */
  brand?: 'nvidia' | 'amd';
  label: string;
  model: string;
  variant: string;
  vramGb: number;
  price: number | null;
  lastUpdated: string | null;
  /** Where the price came from, e.g. "estimate: median of 24 eBay Buy It Now asks x 0.9". */
  basis?: string;
}

export interface RamBenchmark {
  id: string;
  kind: 'ram';
  label: string;
  generation: 'DDR4' | 'DDR5';
  totalGb: number;
  sticks: number;
  formFactor: 'desktop' | 'laptop';
  price: number | null;
  lastUpdated: string | null;
  basis?: string;
}

export type Benchmark = GpuBenchmark | RamBenchmark;

export interface BenchmarkFile {
  notes?: string;
  items: Benchmark[];
}

export type Source = 'ebay' | 'facebook' | 'gumtree' | 'vinted' | 'reddit' | 'cex' | 'ocuk' | 'backmarket' | 'other';
export type BuyingOption = 'FIXED_PRICE' | 'AUCTION';

export interface Listing {
  source: Source;
  id?: string;
  title: string;
  /** Item price, or current bid for an auction. */
  price: number;
  /** Postage to you. 0 for collection. */
  postage: number;
  /** eBay showed no postage price (calculated at checkout, or collection only). */
  postageUnknown?: boolean;
  condition?: string;
  buyingOption?: BuyingOption;
  sellerType?: SellerType | 'unknown';
  /** Overrides the estimated buyer fee, e.g. the exact Vinted fee from checkout. */
  buyerFeeOverride?: number;
  url?: string;
  sellerUsername?: string;
  sellerFeedbackScore?: number;
  sellerFeedbackPercent?: number;
  listedAt?: string;
  endsAt?: string;
  bidCount?: number;
}
