import { Logger } from '@nestjs/common';
import { darajaTimestamp, MpesaClient, MpesaError } from './mpesa.client';

const config = {
  baseUrl: 'http://daraja.test',
  consumerKey: 'key',
  consumerSecret: 'secret',
  shortcode: '174379',
  till: '5123456',
  transactionType: 'CustomerBuyGoodsOnline',
  passkey: 'passkey',
  callbackUrl: 'https://agrilink.example/api/v1/webhooks/mpesa/s3cret',
  callbackSecret: 's3cret',
  allowedCallbackIps: [],
};
const client = (over: Record<string, unknown> = {}) => new MpesaClient({ mpesa: { ...config, ...over } } as any);

const reply = (json: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => json }) as Response;
const tokenReply = () => reply({ access_token: 'tok', expires_in: '3599' });
const pushReply = () =>
  reply({ ResponseCode: '0', MerchantRequestID: 'mr-1', CheckoutRequestID: 'ws_CO_1', ResponseDescription: 'Success' });
const push = { amount: '20400.0000', phone: '+254712345678', accountReference: 'AL2026000123XYZ', description: 'AgriLink order refund' };

let fetchMock: jest.SpyInstance;
beforeEach(() => {
  fetchMock = jest.spyOn(global, 'fetch');
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined); // the client logs failures on purpose; keep test output clean
});
afterEach(() => jest.restoreAllMocks());

const bodyOf = (call: number) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);

describe('darajaTimestamp', () => {
  it('writes East Africa Time as YYYYMMDDHHmmss', () => {
    expect(darajaTimestamp(new Date('2026-12-05T10:00:00Z'))).toBe('20261205130000');
  });

  it('rolls over into the next day and month, because EAT is three hours ahead of UTC', () => {
    expect(darajaTimestamp(new Date('2026-12-05T21:30:15Z'))).toBe('20261206003015');
    expect(darajaTimestamp(new Date('2026-12-31T22:00:00Z'))).toBe('20270101010000');
  });
});

describe('MpesaClient.stkPush', () => {
  it('sends the request Daraja expects for a Buy Goods till', async () => {
    fetchMock.mockResolvedValueOnce(tokenReply()).mockResolvedValueOnce(pushReply());
    const result = await client().stkPush(push);

    expect(result).toEqual({ merchantRequestId: 'mr-1', checkoutRequestId: 'ws_CO_1' });
    const body = bodyOf(1);
    expect(body).toMatchObject({
      BusinessShortCode: '174379',
      TransactionType: 'CustomerBuyGoodsOnline',
      Amount: 20400,
      PartyA: '254712345678',
      PhoneNumber: '254712345678',
      PartyB: '5123456',
      CallBackURL: config.callbackUrl,
    });
    expect(Number.isInteger(body.Amount)).toBe(true);
    expect(body.Timestamp).toMatch(/^\d{14}$/);
    expect(body.Password).toBe(Buffer.from(`174379passkey${body.Timestamp}`).toString('base64'));
  });

  it('cuts the reference and description to the lengths Daraja allows', async () => {
    fetchMock.mockResolvedValueOnce(tokenReply()).mockResolvedValueOnce(pushReply());
    await client().stkPush(push);
    expect(bodyOf(1).AccountReference).toHaveLength(12);
    expect(bodyOf(1).TransactionDesc).toHaveLength(13);
  });

  it('uses the transaction type it is configured with', async () => {
    fetchMock.mockResolvedValueOnce(tokenReply()).mockResolvedValueOnce(pushReply());
    await client({ transactionType: 'CustomerPayBillOnline' }).stkPush(push);
    expect(bodyOf(1).TransactionType).toBe('CustomerPayBillOnline');
  });

  it('signs in with the consumer key and secret, and reuses the token', async () => {
    fetchMock.mockResolvedValueOnce(tokenReply()).mockResolvedValueOnce(pushReply()).mockResolvedValueOnce(pushReply());
    const c = client();
    await c.stkPush(push);
    await c.stkPush(push);
    const tokenCalls = fetchMock.mock.calls.filter((call) => String(call[0]).includes('/oauth/'));
    expect(tokenCalls).toHaveLength(1);
    expect((tokenCalls[0][1] as any).headers.Authorization).toBe(`Basic ${Buffer.from('key:secret').toString('base64')}`);
    expect((fetchMock.mock.calls[1][1] as any).headers.Authorization).toBe('Bearer tok');
  });

  it('treats a rejection from Safaricom as a clean failure', async () => {
    fetchMock.mockResolvedValueOnce(tokenReply()).mockResolvedValueOnce(reply({ ResponseCode: '1', ResponseDescription: 'Invalid phone' }));
    await expect(client().stkPush(push)).rejects.toMatchObject({ outcomeUnknown: false, message: 'Invalid phone' });
  });

  it('treats a dropped connection during the push as an unknown outcome, because the phone may still be prompted', async () => {
    fetchMock.mockResolvedValueOnce(tokenReply()).mockRejectedValueOnce(new Error('socket hang up'));
    await expect(client().stkPush(push)).rejects.toMatchObject({ outcomeUnknown: true });
  });

  it('treats a failure to sign in as clean, because nothing was sent yet', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ENOTFOUND'));
    await expect(client().stkPush(push)).rejects.toMatchObject({ outcomeUnknown: false });
  });

  it('treats a server error as unknown and a client error as clean', async () => {
    fetchMock.mockResolvedValueOnce(tokenReply()).mockResolvedValueOnce(reply({ errorMessage: 'upstream' }, 503));
    await expect(client().stkPush(push)).rejects.toMatchObject({ outcomeUnknown: true });
    fetchMock.mockResolvedValueOnce(reply({ errorMessage: 'bad request' }, 400));
    await expect(client().stkPush(push)).rejects.toMatchObject({ outcomeUnknown: false });
  });

  it('refuses to run when M-Pesa is not configured', async () => {
    const c = new MpesaClient({ mpesa: null } as any);
    expect(c.enabled).toBe(false);
    await expect(c.stkPush(push)).rejects.toBeInstanceOf(MpesaError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('MpesaClient.stkQuery', () => {
  const ask = async (queryReply: Response) => {
    fetchMock.mockResolvedValueOnce(tokenReply()).mockResolvedValueOnce(queryReply);
    return client().stkQuery('ws_CO_1');
  };

  it('reports success only for result code 0', async () => {
    expect(await ask(reply({ ResultCode: '0', ResultDesc: 'ok' }))).toMatchObject({ status: 'SUCCESS' });
  });

  it.each(['1', '1032', '1037', '2001'])('reports failure for result code %s', async (code) => {
    expect(await ask(reply({ ResultCode: code, ResultDesc: 'no' }))).toMatchObject({ status: 'FAILED', resultCode: code });
  });

  it('reports "still processing" for Daraja\'s processing error, instead of failing', async () => {
    expect(await ask(reply({ errorCode: '500.001.1001', errorMessage: 'The transaction is being processed' }, 500))).toMatchObject({
      status: 'PROCESSING',
    });
  });

  it('does not decide anything when there is no result yet', async () => {
    expect(await ask(reply({ ResponseCode: '0' }))).toMatchObject({ status: 'PROCESSING' });
  });
});
