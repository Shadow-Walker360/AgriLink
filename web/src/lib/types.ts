export type Role = 'FARMER' | 'BUYER' | 'ADMIN';

export interface User {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  role: Role;
  verification: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  county: string | null;
  subCounty: string | null;
}

export interface Listing {
  id: string;
  sellerId: string;
  farmId: string | null;
  crop: string;
  grade: string;
  description: string | null;
  quantityKg: string;
  reservedKg: string;
  soldKg: string;
  availableKg: string;
  pricePerKg: string;
  county: string;
  subCounty: string;
  harvestDate: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'SOLD_OUT' | 'EXPIRED' | 'WITHDRAWN';
  version: number;
  publishedAt: string | null;
  seller?: { name: string; verified: boolean };
}

export interface ListingPage {
  total: number;
  limit: number;
  offset: number;
  items: Listing[];
}

export interface Offer {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  parentOfferId: string | null;
  proposedBy: string;
  quantityKg: string;
  pricePerKg: string;
  deliveryMode: 'COLLECT' | 'DELIVER';
  deliveryLocation: string | null;
  note: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'COUNTERED' | 'WITHDRAWN' | 'EXPIRED';
  expiresAt: string;
  createdAt: string;
}

export interface OfferRow extends Offer {
  crop: string;
  grade: string;
  askingPricePerKg: string;
  buyerName: string;
  sellerName: string;
}

export type OrderStatus = 'AWAITING_PAYMENT' | 'CONFIRMED' | 'IN_FULFILMENT' | 'FULFILLED' | 'CLOSED' | 'CANCELLED' | 'DISPUTED';

export interface Order {
  id: string;
  orderNumber: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  quantityKg: string;
  pricePerKg: string;
  subtotal: string;
  platformFee: string;
  total: string;
  deliveryMode: 'COLLECT' | 'DELIVER';
  deliveryLocation: string | null;
  cropSnapshot: string;
  gradeSnapshot: string;
  countySnapshot: string;
  status: OrderStatus;
  createdAt: string;
}

export interface Delivery {
  status: 'NOT_SCHEDULED' | 'SCHEDULED' | 'DISPATCHED' | 'DELIVERED' | 'ACCEPTED' | 'PARTIALLY_ACCEPTED' | 'REJECTED';
  dispatchedAt: string | null;
  deliveredAt: string | null;
  deliveredKg: string | null;
  acceptedKg: string | null;
}

export interface OrderDetail extends Order {
  delivery: Delivery;
  buyer: { name: string; phone?: string };
  seller: { name: string; phone?: string };
}

export interface Payment {
  id: string;
  orderId: string;
  status: 'CREATED' | 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED' | 'REQUIRES_REVIEW' | 'REFUND_PENDING' | 'REFUNDED';
  amount: string;
  phone: string;
  receipt: string | null;
  failureReason: string | null;
}

export interface Farm {
  id: string;
  name: string;
  county: string;
  subCounty: string;
  areaAcres: string | null;
}

export interface CropPrice {
  crop: string;
  soldAvgPerKg: string | null;
  soldKg: string;
  sales: number;
  activeListings: number;
  lowestAskPerKg: string | null;
  highestAskPerKg: string | null;
}

export interface Catalog {
  crops: string[];
  grades: string[];
  counties: string[];
  currency: string;
  platformFeeRate: string;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface Dispute {
  id: string;
  orderId: string;
  raisedBy: string;
  reason: string;
  status: 'OPEN' | 'RESOLVED';
  resolution: string | null;
  refundBuyer: boolean | null;
  createdAt: string;
}
