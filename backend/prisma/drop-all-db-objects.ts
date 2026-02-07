import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function dropAllDatabaseObjects() {
  console.log(
    '⚠️  WARNING: This will drop ALL tables, sequences, and types from the database!',
  );
  console.log('🔄 Starting database cleanup...\n');

  try {
    console.log('📋 Fetching all tables...');
    const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename 
      FROM pg_tables 
      WHERE schemaname = 'public'
    `;

    if (tables.length > 0) {
      console.log(`Found ${tables.length} tables to drop:`);
      for (const table of tables) {
        console.log(`  - ${table.tablename}`);
      }

      console.log('\n🗑️  Dropping all tables...');
      for (const table of tables) {
        await prisma.$executeRawUnsafe(
          `DROP TABLE IF EXISTS "${table.tablename}" CASCADE`,
        );
        console.log(`  ✓ Dropped table: ${table.tablename}`);
      }
    } else {
      console.log('No tables found.');
    }

    // Drop all sequences
    console.log('\n📊 Fetching all sequences...');
    const sequences = await prisma.$queryRaw<Array<{ sequencename: string }>>`
      SELECT sequencename 
      FROM pg_sequences 
      WHERE schemaname = 'public'
    `;

    if (sequences.length > 0) {
      console.log(`Found ${sequences.length} sequences to drop:`);
      for (const seq of sequences) {
        console.log(`  - ${seq.sequencename}`);
      }

      console.log('\n🗑️  Dropping all sequences...');
      for (const seq of sequences) {
        await prisma.$executeRawUnsafe(
          `DROP SEQUENCE IF EXISTS "${seq.sequencename}" CASCADE`,
        );
        console.log(`  ✓ Dropped sequence: ${seq.sequencename}`);
      }
    } else {
      console.log('No sequences found.');
    }

    // Drop all custom types (enums)
    console.log('\n🔤 Fetching all custom types...');
    const types = await prisma.$queryRaw<Array<{ typname: string }>>`
      SELECT t.typname
      FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public'
        AND t.typtype = 'e'
    `;

    if (types.length > 0) {
      console.log(`Found ${types.length} custom types to drop:`);
      for (const type of types) {
        console.log(`  - ${type.typname}`);
      }

      console.log('\n🗑️  Dropping all custom types...');
      for (const type of types) {
        await prisma.$executeRawUnsafe(
          `DROP TYPE IF EXISTS "${type.typname}" CASCADE`,
        );
        console.log(`  ✓ Dropped type: ${type.typname}`);
      }
    } else {
      console.log('No custom types found.');
    }

    console.log('\n✅ Database cleanup completed successfully!');
    console.log(
      '💡 You may want to run: npx prisma migrate deploy or npx prisma db push',
    );
  } catch (error) {
    console.error('\n❌ Error during database cleanup:', error);
    throw error;
  }
}

dropAllDatabaseObjects()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
