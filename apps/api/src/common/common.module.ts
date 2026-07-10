import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { Tenant, TenantSchema } from "../tenants/schemas/tenant.schema";
import { User, UserSchema } from "../users/schemas/user.schema";
import { AdminGuard } from "./guards/admin.guard";
import { RateLimitGuard } from "./guards/rate-limit.guard";
import { SessionGuard } from "./guards/session.guard";
import { SessionAccessService } from "./services/session-access.service";

@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Tenant.name, schema: TenantSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  providers: [SessionAccessService, SessionGuard, AdminGuard, RateLimitGuard],
  exports: [SessionAccessService, SessionGuard, AdminGuard, RateLimitGuard],
})
export class CommonModule {}
