import { createServer, IncomingMessage, Server } from 'http';
import { AddressInfo } from 'net';

export interface FakeDarajaOptions {
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  passkey: string;
  till: string;
  /** What Daraja should be asked for. Buy Goods unless a test says otherwise. */
  transactionType?: string;
}

type PushMode = 'ok' | 'reject' | 'drop';

/**
 * A local stand-in for Safaricom's Daraja API that follows the documented request and response formats.
 * It checks every request the way Daraja does, so a malformed request fails the test instead of passing silently.
 */
export class FakeDaraja {
  private server: Server;
  private seq = 0;
  pushMode: PushMode = 'ok';
  pushes: Array<Record<string, any>> = [];
  queries: string[] = [];
  results = new Map<string, { code: string; desc: string }>();
  problems: string[] = [];

  constructor(private readonly o: FakeDarajaOptions) {
    this.server = createServer((req, res) => void this.handle(req, res));
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  reset(): void {
    this.pushMode = 'ok';
    this.pushes = [];
    this.queries = [];
    this.results.clear();
    this.problems = [];
  }

  setResult(checkoutRequestId: string, code: string, desc = ''): void {
    this.results.set(checkoutRequestId, { code, desc });
  }

  private async body(req: IncomingMessage): Promise<any> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  }

  private async handle(req: IncomingMessage, res: any): Promise<void> {
    const send = (status: number, json: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(json));
    };
    const url = req.url ?? '';

    if (url.startsWith('/oauth/v1/generate')) {
      const expected = `Basic ${Buffer.from(`${this.o.consumerKey}:${this.o.consumerSecret}`).toString('base64')}`;
      if (req.headers.authorization !== expected) return send(400, { errorMessage: 'Invalid credentials' });
      return send(200, { access_token: 'fake-token', expires_in: '3599' });
    }
    if (req.headers.authorization !== 'Bearer fake-token') return send(401, { errorMessage: 'Invalid Access Token' });

    const body = await this.body(req);
    const expectedPassword = Buffer.from(`${this.o.shortcode}${this.o.passkey}${body.Timestamp}`).toString('base64');
    if (body.Password !== expectedPassword) this.problems.push(`bad password on ${url}`);
    if (!/^\d{14}$/.test(String(body.Timestamp))) this.problems.push('bad timestamp');
    if (body.BusinessShortCode !== this.o.shortcode) this.problems.push('bad shortcode');

    if (url.startsWith('/mpesa/stkpush/v1/processrequest')) {
      if (body.TransactionType !== (this.o.transactionType ?? 'CustomerBuyGoodsOnline'))
        this.problems.push(`wrong transaction type ${body.TransactionType}`);
      if (body.PartyB !== this.o.till) this.problems.push('PartyB is not the till');
      if (!Number.isInteger(body.Amount) || body.Amount < 1) this.problems.push(`amount must be a whole number, got ${body.Amount}`);
      if (!/^254[17]\d{8}$/.test(String(body.PhoneNumber)) || body.PartyA !== body.PhoneNumber) this.problems.push('bad phone number');
      if (String(body.AccountReference).length > 12) this.problems.push('account reference too long');
      if (String(body.TransactionDesc).length > 13) this.problems.push('description too long');
      if (!String(body.CallBackURL).startsWith('https://')) this.problems.push('callback must be https');
      this.pushes.push(body);
      if (this.pushMode === 'drop') return void req.socket.destroy();
      if (this.pushMode === 'reject')
        return send(400, { requestId: 'x', errorCode: '400.002.02', errorMessage: 'Bad Request - Invalid PhoneNumber' });
      this.seq += 1;
      return send(200, {
        MerchantRequestID: `mr-${this.seq}`,
        CheckoutRequestID: `ws_CO_${String(this.seq).padStart(6, '0')}`,
        ResponseCode: '0',
        ResponseDescription: 'Success. Request accepted for processing',
        CustomerMessage: 'Success. Request accepted for processing',
      });
    }

    if (url.startsWith('/mpesa/stkpushquery/v1/query')) {
      this.queries.push(body.CheckoutRequestID);
      const r = this.results.get(body.CheckoutRequestID);
      if (!r) return send(500, { requestId: 'x', errorCode: '500.001.1001', errorMessage: 'The transaction is being processed' });
      return send(200, {
        ResponseCode: '0',
        ResponseDescription: 'The service request has been accepted successfully',
        MerchantRequestID: 'mr',
        CheckoutRequestID: body.CheckoutRequestID,
        ResultCode: r.code,
        ResultDesc: r.desc,
      });
    }
    return send(404, {});
  }
}
