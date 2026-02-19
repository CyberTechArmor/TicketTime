-- ============================================================
-- Ticketing System — Schema + Seed Data
-- ============================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- Tables
-- ============================================================

CREATE TABLE IF NOT EXISTS workgroups (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            TEXT UNIQUE NOT NULL,
    stages          TEXT[],
    agents          TEXT[],
    submission_types TEXT[],
    url_forms       TEXT,
    url_ticket_only TEXT,
    created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username        TEXT UNIQUE NOT NULL,
    display_name    TEXT,
    role            TEXT CHECK (role IN ('admin','agent','viewer')) DEFAULT 'viewer',
    workgroup_id    UUID REFERENCES workgroups(id),
    created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tickets (
    id              SERIAL PRIMARY KEY,
    ticket_number   TEXT UNIQUE,
    title           TEXT NOT NULL,
    description     TEXT,
    submitter       TEXT NOT NULL,
    assignee        TEXT,
    workgroup_id    UUID REFERENCES workgroups(id),
    category        TEXT,
    status          TEXT NOT NULL DEFAULT 'Open',
    location        TEXT,
    created_at      TIMESTAMPTZ DEFAULT now(),
    updated_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS comments (
    id              SERIAL PRIMARY KEY,
    ticket_id       INTEGER REFERENCES tickets(id) ON DELETE CASCADE,
    author          TEXT NOT NULL,
    body            TEXT NOT NULL,
    created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notes (
    id              SERIAL PRIMARY KEY,
    ticket_id       INTEGER REFERENCES tickets(id) ON DELETE CASCADE,
    author          TEXT NOT NULL,
    note            TEXT NOT NULL,
    created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attachments (
    id              SERIAL PRIMARY KEY,
    ticket_id       INTEGER REFERENCES tickets(id) ON DELETE CASCADE,
    filename        TEXT NOT NULL,
    stored_name     TEXT NOT NULL,
    mimetype        TEXT,
    size_bytes      INTEGER,
    uploaded_by     TEXT,
    is_comment_image BOOLEAN DEFAULT false,
    created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS locations (
    id              SERIAL PRIMARY KEY,
    department_name TEXT UNIQUE NOT NULL,
    created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS submission_forms (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workgroup_id    UUID REFERENCES workgroups(id),
    title           TEXT NOT NULL,
    content         TEXT NOT NULL,
    is_active       BOOLEAN DEFAULT true,
    created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ticket_events (
    id              SERIAL PRIMARY KEY,
    ticket_id       INTEGER REFERENCES tickets(id) ON DELETE CASCADE,
    event_type      TEXT,
    from_value      TEXT,
    to_value        TEXT,
    actor           TEXT,
    created_at      TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- Auto-generate ticket_number
-- ============================================================

CREATE OR REPLACE FUNCTION set_ticket_number()
RETURNS TRIGGER AS $$
BEGIN
    NEW.ticket_number := 'TKT-' || LPAD(NEW.id::TEXT, 4, '0');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_ticket_number
    BEFORE INSERT ON tickets
    FOR EACH ROW
    EXECUTE FUNCTION set_ticket_number();

-- ============================================================
-- Seed Data
-- ============================================================

-- Workgroups
INSERT INTO workgroups (id, name, stages, agents, submission_types, url_forms, url_ticket_only) VALUES
    ('a0000000-0000-0000-0000-000000000001', 'IT Support',
     ARRAY['New','In Progress','Pending','Resolved'],
     ARRAY['alice','bob'],
     ARRAY['Hardware','Software','Network','Account Access'],
     NULL, NULL),
    ('a0000000-0000-0000-0000-000000000002', 'HR',
     NULL,
     ARRAY['carol'],
     ARRAY['Onboarding','Offboarding','Benefits','Policy Question'],
     NULL, NULL),
    ('a0000000-0000-0000-0000-000000000003', 'Facilities',
     ARRAY['Reported','Scheduled','Complete'],
     ARRAY['alice'],
     ARRAY['Maintenance','Safety','Cleaning','Move Request'],
     NULL, NULL);

-- Users
INSERT INTO users (username, display_name, role, workgroup_id) VALUES
    ('alice', 'Alice Admin',   'admin', 'a0000000-0000-0000-0000-000000000001'),
    ('bob',   'Bob Agent',     'agent', 'a0000000-0000-0000-0000-000000000001'),
    ('carol', 'Carol Agent',   'agent', 'a0000000-0000-0000-0000-000000000002'),
    ('dave',  'Dave Viewer',   'viewer', NULL);

-- Locations
INSERT INTO locations (department_name) VALUES
    ('Headquarters'),
    ('Engineering'),
    ('Finance'),
    ('Remote'),
    ('Other');

-- Sample Tickets (20)
-- IT Support tickets (workgroup 1)
INSERT INTO tickets (title, description, submitter, assignee, workgroup_id, category, status, location, created_at, updated_at) VALUES
    ('Laptop screen flickering', 'My laptop screen flickers intermittently when on battery power. Started yesterday.', 'dave', 'alice', 'a0000000-0000-0000-0000-000000000001', 'Hardware', 'New', 'Headquarters', now() - interval '2 days', now() - interval '2 days'),
    ('Cannot connect to VPN', 'Getting timeout errors when trying to connect to the corporate VPN from home.', 'bob', 'bob', 'a0000000-0000-0000-0000-000000000001', 'Network', 'In Progress', 'Remote', now() - interval '3 days', now() - interval '1 day'),
    ('New monitor request', 'Need a second monitor for dual-screen setup in Engineering.', 'carol', 'alice, bob', 'a0000000-0000-0000-0000-000000000001', 'Hardware', 'Pending', 'Engineering', now() - interval '5 days', now() - interval '2 days'),
    ('Email not syncing on phone', 'Outlook app on iPhone stopped syncing after the last update.', 'dave', NULL, 'a0000000-0000-0000-0000-000000000001', 'Software', 'New', 'Remote', now() - interval '1 day', now() - interval '1 day'),
    ('Password reset for legacy system', 'Need password reset for the old inventory management system.', 'alice', 'bob', 'a0000000-0000-0000-0000-000000000001', 'Account Access', 'Resolved', 'Headquarters', now() - interval '10 days', now() - interval '8 days'),
    ('Software license expired', 'Adobe Creative Suite license has expired on my workstation.', 'carol', 'alice', 'a0000000-0000-0000-0000-000000000001', 'Software', 'In Progress', 'Engineering', now() - interval '4 days', now() - interval '1 day'),
    ('Printer jamming frequently', 'The 3rd floor printer jams every few prints. Needs servicing.', 'bob', 'alice', 'a0000000-0000-0000-0000-000000000001', 'Hardware', 'New', 'Headquarters', now() - interval '1 day', now() - interval '1 day'),
    ('Wi-Fi drops in conference room B', 'Intermittent Wi-Fi disconnects during meetings in conf room B.', 'dave', 'bob', 'a0000000-0000-0000-0000-000000000001', 'Network', 'Resolved', 'Headquarters', now() - interval '15 days', now() - interval '12 days');

-- HR tickets (workgroup 2, uses default stages: Open, In Progress, Completed)
INSERT INTO tickets (title, description, submitter, assignee, workgroup_id, category, status, location, created_at, updated_at) VALUES
    ('New hire onboarding - Sarah', 'Sarah Chen starts on Monday. Need full onboarding package prepared.', 'alice', 'carol', 'a0000000-0000-0000-0000-000000000002', 'Onboarding', 'In Progress', 'Headquarters', now() - interval '3 days', now() - interval '1 day'),
    ('Benefits enrollment question', 'Question about dental coverage options for family plan.', 'dave', 'carol', 'a0000000-0000-0000-0000-000000000002', 'Benefits', 'Open', 'Remote', now() - interval '2 days', now() - interval '2 days'),
    ('Update emergency contacts', 'Need to update my emergency contact information in the system.', 'bob', NULL, 'a0000000-0000-0000-0000-000000000002', 'Policy Question', 'Open', 'Engineering', now() - interval '1 day', now() - interval '1 day'),
    ('Offboarding checklist - Mike', 'Mike is leaving on Friday. Need to process offboarding.', 'alice', 'carol', 'a0000000-0000-0000-0000-000000000002', 'Offboarding', 'Completed', 'Headquarters', now() - interval '14 days', now() - interval '10 days'),
    ('PTO policy clarification', 'Can unused PTO be carried over to next year? Need official policy.', 'carol', NULL, 'a0000000-0000-0000-0000-000000000002', 'Policy Question', 'Open', 'Finance', now() - interval '6 hours', now() - interval '6 hours'),
    ('Health insurance change', 'I got married and need to add my spouse to the health plan.', 'dave', 'carol', 'a0000000-0000-0000-0000-000000000002', 'Benefits', 'In Progress', 'Remote', now() - interval '5 days', now() - interval '3 days');

-- Facilities tickets (workgroup 3)
INSERT INTO tickets (title, description, submitter, assignee, workgroup_id, category, status, location, created_at, updated_at) VALUES
    ('Broken AC in server room', 'Temperature in the server room is rising. AC unit appears to be malfunctioning.', 'bob', 'alice', 'a0000000-0000-0000-0000-000000000003', 'Maintenance', 'Reported', 'Headquarters', now() - interval '1 day', now() - interval '1 day'),
    ('Office move - Engineering team', 'Engineering team needs to move from 2nd to 4th floor next month.', 'alice', 'alice', 'a0000000-0000-0000-0000-000000000003', 'Move Request', 'Scheduled', 'Engineering', now() - interval '7 days', now() - interval '3 days'),
    ('Parking lot lights out', 'Several lights in the south parking lot are not working. Safety concern.', 'dave', NULL, 'a0000000-0000-0000-0000-000000000003', 'Safety', 'Reported', 'Headquarters', now() - interval '2 days', now() - interval '2 days'),
    ('Deep clean request - 5th floor', 'The 5th floor carpets need deep cleaning.', 'carol', 'alice', 'a0000000-0000-0000-0000-000000000003', 'Cleaning', 'Complete', 'Headquarters', now() - interval '20 days', now() - interval '15 days'),
    ('Replace kitchen faucet', 'The faucet in the 3rd floor kitchen is leaking constantly.', 'bob', 'alice', 'a0000000-0000-0000-0000-000000000003', 'Maintenance', 'Scheduled', 'Headquarters', now() - interval '4 days', now() - interval '2 days'),
    ('Fire extinguisher inspection', 'Annual fire extinguisher inspection is overdue for floors 1-3.', 'alice', NULL, 'a0000000-0000-0000-0000-000000000003', 'Safety', 'Reported', 'Headquarters', now() - interval '3 days', now() - interval '3 days');

-- Comments on some tickets
INSERT INTO comments (ticket_id, author, body, created_at) VALUES
    (1, 'alice', 'Can you tell me the laptop model and serial number?', now() - interval '1 day'),
    (1, 'dave', 'It''s a Dell Latitude 5520, serial: ABCD1234', now() - interval '23 hours'),
    (2, 'bob', 'I''ve checked the VPN server logs. Seeing timeout issues for several users.', now() - interval '2 days'),
    (2, 'bob', 'Updated VPN client config. Can you try again?', now() - interval '1 day'),
    (3, 'alice', 'What size monitor do you prefer? 24" or 27"?', now() - interval '4 days'),
    (3, 'carol', '27 inch would be great if available.', now() - interval '3 days'),
    (3, 'bob', 'We have Dell 27" monitors in stock. Will arrange delivery.', now() - interval '2 days'),
    (9, 'carol', 'Onboarding package is being prepared. IT equipment ordered.', now() - interval '2 days'),
    (9, 'alice', 'Desk and badge are ready. Please confirm the start date.', now() - interval '1 day'),
    (10, 'carol', 'I''ll send you the dental plan comparison document.', now() - interval '1 day'),
    (15, 'alice', 'This is urgent. Server room temp is at 85°F.', now() - interval '12 hours'),
    (15, 'bob', 'Called HVAC contractor. They''re sending someone today.', now() - interval '6 hours');

-- Notes (internal staff notes)
INSERT INTO notes (ticket_id, author, note, created_at) VALUES
    (1, 'alice', 'Dave''s laptop is under warranty. Check with Dell for replacement screen.', now() - interval '1 day'),
    (2, 'bob', 'VPN server was overloaded. Added capacity. Monitoring.', now() - interval '1 day'),
    (3, 'alice', 'Budget approved for monitor purchase. PO #4521.', now() - interval '3 days'),
    (5, 'bob', 'Legacy system admin contacted. Reset completed.', now() - interval '9 days'),
    (9, 'carol', 'Sarah needs special software: Figma Pro license.', now() - interval '2 days'),
    (15, 'alice', 'HVAC contractor: AirCool Services, contact: 555-0123', now() - interval '12 hours');

-- Ticket Events (audit log)
INSERT INTO ticket_events (ticket_id, event_type, from_value, to_value, actor, created_at) VALUES
    (1, 'created', NULL, 'New', 'dave', now() - interval '2 days'),
    (2, 'created', NULL, 'New', 'bob', now() - interval '3 days'),
    (2, 'status_changed', 'New', 'In Progress', 'bob', now() - interval '2 days'),
    (3, 'created', NULL, 'New', 'carol', now() - interval '5 days'),
    (3, 'status_changed', 'New', 'In Progress', 'alice', now() - interval '4 days'),
    (3, 'status_changed', 'In Progress', 'Pending', 'alice', now() - interval '2 days'),
    (3, 'assigned', NULL, 'alice, bob', 'alice', now() - interval '4 days'),
    (5, 'status_changed', 'In Progress', 'Resolved', 'bob', now() - interval '8 days'),
    (9, 'status_changed', 'Open', 'In Progress', 'carol', now() - interval '2 days'),
    (12, 'status_changed', 'In Progress', 'Completed', 'carol', now() - interval '10 days'),
    (15, 'created', NULL, 'Reported', 'bob', now() - interval '1 day'),
    (16, 'status_changed', 'Reported', 'Scheduled', 'alice', now() - interval '3 days');

-- Submission Forms
INSERT INTO submission_forms (workgroup_id, title, content, is_active) VALUES
    ('a0000000-0000-0000-0000-000000000001', 'Hardware Request', E'## Q1: What type of hardware do you need? [single] [required]\n- [ ] Laptop\n- [ ] Monitor\n- [ ] Keyboard/Mouse\n- [ ] Headset\n- [ ] Other: ___________\n\n## Q2: How many units? [text] [required]\n\n## Q3: Business justification [text] [required]', true),
    ('a0000000-0000-0000-0000-000000000001', 'Software Installation', E'## Q1: What software do you need installed? [text] [required]\n\n## Q2: Is this software already licensed? [single] [required]\n- [ ] Yes, I have a license key\n- [ ] No, need to purchase\n- [ ] Not sure\n\n## Q3: Urgency [single] [required]\n- [ ] Low - within a week\n- [ ] Medium - within 2 days\n- [ ] High - today\n- [ ] Other: ___________', true);
