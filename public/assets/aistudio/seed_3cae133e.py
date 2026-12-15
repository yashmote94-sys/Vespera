import os
from app.database.connection import SessionLocal, engine, Base
from app.database.models import Tenant, User, Table, MenuCategory, MenuItem, RoleEnum
from app.core.security import get_password_hash

def seed_db():
    print("Dropping old tables...")
    Base.metadata.drop_all(bind=engine)
    print("Creating new tables...")
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()

    print("Creating Bar (Tenant)...")
    bar = Tenant(name="The Rusty Anchor", slug="rusty-anchor")
    db.add(bar)
    db.commit()
    db.refresh(bar)

    print("Creating Staff & Admin Accounts...")
    super_admin = User(tenant_id=None, email="super@tabletap.com", hashed_password=get_password_hash("password123"), role=RoleEnum.SUPER_ADMIN)
    admin = User(tenant_id=bar.id, email="admin@rusty.com", hashed_password=get_password_hash("password123"), role=RoleEnum.BAR_OWNER)
    waiter = User(tenant_id=bar.id, email="waiter@rusty.com", hashed_password=get_password_hash("password123"), role=RoleEnum.WAITER)
    db.add_all([super_admin, admin, waiter])
    db.commit()

    print("Creating Table 10...")
    table1 = Table(tenant_id=bar.id, number="10", qr_token="table_10_secret_xyz")
    db.add(table1)

    print("Creating Menu Categories...")
    drinks = MenuCategory(tenant_id=bar.id, name="Drinks")
    food = MenuCategory(tenant_id=bar.id, name="Food")
    db.add_all([drinks, food])
    db.commit()

    print("Creating Menu Items...")
    beer = MenuItem(tenant_id=bar.id, category_id=drinks.id, name="Craft IPA", price=350.00, description="Hoppy and crisp local brew.")
    cocktail = MenuItem(tenant_id=bar.id, category_id=drinks.id, name="Old Fashioned", price=450.00, description="Bourbon, bitters, orange peel.")
    fries = MenuItem(tenant_id=bar.id, category_id=food.id, name="Loaded Truffle Fries", price=250.00, description="Parmesan and truffle oil.")
    burger = MenuItem(tenant_id=bar.id, category_id=food.id, name="Smash Burger", price=400.00, description="Double patty with house sauce.")
    db.add_all([beer, cocktail, fries, burger])
    db.commit()

    print("\n" + "="*50)
    print("✅ DATABASE SEEDED SUCCESSFULLY!")
    print("="*50)
    print("👑 SUPER ADMIN LOGIN:")
    print("   URL:      http://localhost:8000/")
    print("   Email:    super@tabletap.com")
    print("   Password: password123")
    print("-" * 50)
    print("🧑‍🍳 STAFF/OWNER LOGIN:")
    print("   URL:      http://localhost:8000/")
    print("   Owner:    admin@rusty.com")
    print("   Waiter:   waiter@rusty.com")
    print("   Password: password123")
    print("-" * 50)
    print("📱 CUSTOMER QR MENU:")
    print("   URL:      http://localhost:8000/menu/rusty-anchor/table_10_secret_xyz")
    print("="*50 + "\n")

if __name__ == "__main__":
    seed_db()