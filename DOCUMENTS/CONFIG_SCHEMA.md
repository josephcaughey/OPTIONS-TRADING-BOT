# Config Schema Validation

- Use `zod` or `joi` for runtime config validation.
- Validate all environment variables and config fields at startup.
- Fail fast if any required config is missing or invalid.
- Example (with zod):

```js
import { z } from 'zod';

const ConfigSchema = z.object({
  IB_HOST: z.string().min(1),
  IB_PORT: z.coerce.number().int().positive(),
  // ...other fields
});

ConfigSchema.parse(process.env);
```
