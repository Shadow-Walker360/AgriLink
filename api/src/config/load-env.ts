import { config } from 'dotenv';
import { join } from 'path';

// Always read api/.env, whichever folder the command was started from. Real environment variables win over the file.
config({ path: join(__dirname, '..', '..', '.env'), quiet: true });
