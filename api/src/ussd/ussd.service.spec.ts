import { UssdService } from './ussd.service';

const farmer = {
  id: 'farmer-1',
  fullName: 'Jane Cheptoo',
  phone: '+254722111222',
  role: 'FARMER',
  status: 'ACTIVE',
  county: 'Nandi',
  subCounty: 'Aldai',
};

function build(user: Record<string, unknown> | null) {
  const insertedUsers: unknown[] = [];
  const db: any = {
    // Each query ends in .limit(); some are ordered first, so both routes lead to the same answer.
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => (user ? [user] : []), orderBy: () => ({ limit: async () => [] }) }) }),
    }),
    insert: () => ({
      values: (v: unknown) => {
        insertedUsers.push(v);
        return { onConflictDoNothing: async () => undefined };
      },
    }),
  };
  const listings = { create: jest.fn().mockResolvedValue({ id: 'abcdef12-0000-0000-0000-000000000000' }) };
  const market = { prices: jest.fn().mockResolvedValue([]) };
  return { service: new UssdService(db, listings as any, market as any), listings, market, insertedUsers };
}

const PHONE = '+254722111222';

describe('USSD: people without an account', () => {
  it('offers to create an account or check prices', async () => {
    const { service } = build(null);
    expect(await service.handle(PHONE, '')).toMatch(/^CON Welcome to AgriLink[\s\S]*1\. Create farmer account/);
  });

  it('walks through registration and creates a farmer with no password', async () => {
    const { service, insertedUsers } = build(null);
    expect(await service.handle(PHONE, '1')).toMatch(/full name/i);
    expect(await service.handle(PHONE, '1*Jane Cheptoo')).toContain('Nandi');
    expect(await service.handle(PHONE, '1*Jane Cheptoo*2')).toMatch(/sub-county/i);
    expect(await service.handle(PHONE, '1*Jane Cheptoo*2*Aldai')).toMatch(/^END Karibu Jane/);
    expect(insertedUsers).toEqual([
      { fullName: 'Jane Cheptoo', phone: PHONE, role: 'FARMER', county: 'Nandi', subCounty: 'Aldai', ussdOnly: true },
    ]);
  });

  it('does not create an account from a bad county, a short name or a blank sub-county', async () => {
    const { service, insertedUsers } = build(null);
    expect(await service.handle(PHONE, '1*Someone*9*Aldai')).toMatch(/^END /);
    expect(await service.handle(PHONE, '1*J*2*Aldai')).toMatch(/^END /);
    expect(await service.handle(PHONE, '1*Someone*2*A')).toMatch(/^END /);
    expect(insertedUsers).toHaveLength(0);
  });

  it('ends politely on an unknown first choice', async () => {
    const { service } = build(null);
    expect(await service.handle(PHONE, '7')).toMatch(/^END Invalid choice/);
  });
});

describe('USSD: who may use it', () => {
  it('sends buyers to the app', async () => {
    const { service } = build({ ...farmer, role: 'BUYER' });
    expect(await service.handle(PHONE, '')).toMatch(/^END Please use the AgriLink app/);
  });

  it('stops suspended accounts', async () => {
    const { service } = build({ ...farmer, status: 'SUSPENDED' });
    expect(await service.handle(PHONE, '')).toMatch(/^END This account is suspended/);
  });

  it('asks farmers without a county to finish their profile before selling', async () => {
    const { service, listings } = build({ ...farmer, county: null });
    expect(await service.handle(PHONE, '1')).toMatch(/^END Please finish your profile/);
    expect(listings.create).not.toHaveBeenCalled();
  });
});

describe('USSD: selling produce', () => {
  it('creates the listing only after the farmer confirms', async () => {
    const { service, listings } = build(farmer);
    expect(await service.handle(PHONE, '1*2*1*500*45')).toContain('500kg Irish potato (A) at KES 45/kg');
    expect(listings.create).not.toHaveBeenCalled();

    expect(await service.handle(PHONE, '1*2*1*500*45*1')).toMatch(/^END Listed!/);
    expect(listings.create).toHaveBeenCalledWith('farmer-1', {
      crop: 'Irish potato',
      grade: 'A',
      quantityKg: '500',
      pricePerKg: '45',
      county: 'Nandi',
      subCounty: 'Aldai',
    });
  });

  it('creates nothing when the farmer cancels', async () => {
    const { service, listings } = build(farmer);
    expect(await service.handle(PHONE, '1*2*1*500*45*2')).toMatch(/^END Cancelled/);
    expect(listings.create).not.toHaveBeenCalled();
  });

  it.each([
    ['1*99', 'crop'],
    ['1*1*9', 'grade'],
    ['1*1*1*abc', 'quantity'],
    ['1*1*1*0', 'quantity'],
    ['1*1*1*100*0', 'price'],
    ['1*1*1*100*-5', 'price'],
    ['1*1*1*100*1e3', 'price'],
  ])('rejects bad input %s (%s) without creating anything', async (text) => {
    const { service, listings } = build(farmer);
    expect(await service.handle(PHONE, text)).toMatch(/^END Invalid/);
    expect(listings.create).not.toHaveBeenCalled();
  });

  it('keeps every screen within the 182 characters a USSD screen allows', async () => {
    const { service } = build(farmer);
    for (const text of ['', '1', '1*1', '1*1*1', '1*1*1*100', '1*1*1*100*30', '4', '2', '3']) {
      expect((await service.handle(PHONE, text)).length).toBeLessThanOrEqual(182);
    }
  });
});

describe('USSD: prices', () => {
  it('says so when there is no data, rather than inventing a price', async () => {
    const { service } = build(farmer);
    expect(await service.handle(PHONE, '4*1')).toMatch(/^END Maize: no recent sales or listings yet/);
  });

  it('shows sold prices and asking prices separately', async () => {
    const { service, market } = build(farmer);
    market.prices.mockResolvedValue([
      { crop: 'Maize', soldAvgPerKg: '52.00', sales: 3, lowestAskPerKg: '50.0000', highestAskPerKg: '60.0000' },
    ]);
    const out = await service.handle(PHONE, '4*1');
    expect(out).toContain('Sold avg: KES 52/kg (3 sales)');
    expect(out).toContain('Asking: KES 50-60/kg');
  });
});
