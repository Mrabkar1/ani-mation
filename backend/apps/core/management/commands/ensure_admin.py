"""Create/refresh the Django admin superuser from env (ADMIN_USERNAME / ADMIN_PASSWORD / ADMIN_EMAIL).

Idempotent; run on every deploy. The password lives only in backend/.env, never in code.
"""
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from config.env import env_str


class Command(BaseCommand):
    help = "Create or update the Django admin superuser from environment variables."

    def handle(self, *args, **opts):
        password = env_str("ADMIN_PASSWORD", "")
        if not password:
            self.stderr.write(self.style.WARNING("ADMIN_PASSWORD is empty — admin account not created/updated."))
            return
        if len(password) < 12:
            raise CommandError("ADMIN_PASSWORD must be at least 12 characters.")
        User = get_user_model()
        user, created = User.objects.get_or_create(username=settings.ADMIN_USERNAME)
        user.is_staff = user.is_superuser = user.is_active = True
        user.email = env_str("ADMIN_EMAIL", "") or user.email
        user.set_password(password)
        user.save()
        self.stdout.write(self.style.SUCCESS(f"Admin '{user.username}' {'created' if created else 'updated'} (password set)."))
