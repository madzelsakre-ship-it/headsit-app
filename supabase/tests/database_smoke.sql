begin;

select plan(8);

select has_table('public', 'businesses', 'businesses table exists');
select has_table('public', 'live_sessions', 'live_sessions table exists');
select has_table('public', 'orders', 'orders table exists');
select has_table('public', 'payments', 'payments table exists');
select has_table('public', 'payment_webhooks', 'payment_webhooks table exists');
select has_table('public', 'notifications', 'notifications table exists');
select has_table('public', 'shops', 'shops compatibility view exists');
select has_function('public', 'create_live_order', array['uuid','uuid','text','text','text','uuid','jsonb','uuid'], 'create_live_order RPC exists');

select * from finish();
rollback;
