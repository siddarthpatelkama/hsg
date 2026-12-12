-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 003: Partner Telangana Schools, Test Location & Additional Admin
-- Safe & idempotent: can be run directly in Supabase SQL Editor.
-- ============================================================================

-- 0. Ensure is_admin() matches JWT email or auth.users email cleanly
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_emails ae
    WHERE lower(trim(ae.email)) = lower(trim(coalesce(
      nullif(auth.jwt() ->> 'email', ''),
      (SELECT u.email FROM auth.users u WHERE u.id = auth.uid()),
      ''
    )))
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 1. Authorize State HQ Admin Gmail IDs
INSERT INTO public.admin_emails (email)
VALUES
  ('hindustanscoutsandguidestg@gmail.com'),
  ('snehith.hindhustanscouts@gmail.com'),
  ('www.hindustanscoutsandguidestg@gmail.com')
ON CONFLICT (email) DO NOTHING;

-- Ensure app_config exists (defaults to hindustanscoutsandguidestg@gmail.com if unseeded)
INSERT INTO public.app_config (
  admin_email,
  onboarding_mode,
  allow_field_profile_edit,
  default_geofence_radius_m
)
SELECT
  'hindustanscoutsandguidestg@gmail.com',
  'auto_lock',
  false,
  200
WHERE NOT EXISTS (SELECT 1 FROM public.app_config);

-- If app_config still has placeholder email, update it
UPDATE public.app_config
SET admin_email = 'hindustanscoutsandguidestg@gmail.com',
    updated_at = now()
WHERE admin_email = 'replace-with-admin@gmail.com';

-- 2. Insert HSG State HQ, 18 Partner Telangana Schools & Leader's Hostel Testing Location
INSERT INTO public.schools (
  name,
  place_id,
  address,
  district,
  latitude,
  longitude,
  radius_meters,
  geofence_mode,
  is_active
)
SELECT
  v.name,
  v.place_id,
  v.address,
  v.district,
  v.latitude,
  v.longitude,
  v.radius_meters,
  v.geofence_mode,
  true
FROM (
  VALUES
    (
      'HSG Telangana State Headquarters',
      'hsg-tg-hq-adikmet',
      'Vidya Nagar, Adikmet, Hyderabad, Telangana 500044',
      'Hyderabad',
      17.403600,
      78.514400,
      200,
      'strict'
    ),
    (
      'Sage School Medipalli',
      'kgmid-119trnf00',
      'Sy. No. 26/A, Opp. C.P.R.I., Warangal Hwy, Medipally, Peerzadiguda',
      'Medchal-Malkajgiri',
      17.407100,
      78.604200,
      200,
      'strict'
    ),
    (
      'Vidya Jyothi High School - Branch 1',
      'kgmid-11b63crtq3-b1',
      'Opp. Gram Panchayat Office, Chengicherla, Medipally',
      'Medchal-Malkajgiri',
      17.419800,
      78.606100,
      200,
      'strict'
    ),
    (
      'Vidya Jyothi High School - Branch 2',
      'kgmid-11b63crtq3-b2',
      'Rajesh Nagar / Boduppal Rd, Chengicherla, Medipally',
      'Medchal-Malkajgiri',
      17.417500,
      78.603000,
      200,
      'strict'
    ),
    (
      'Page Schools Nagole - Branch 1',
      'kgmid-11clw7gl5b-b1',
      'DMR Arcade, Anand Nagar X Road, Bandlaguda, Nagole',
      'Medchal-Malkajgiri',
      17.369800,
      78.573100,
      200,
      'strict'
    ),
    (
      'Page Schools Nagole - Branch 2',
      'kgmid-11clw7gl5b-b2',
      'Saru Nagar / Lalitha Nagar, Nagole',
      'Hyderabad',
      17.373500,
      78.567800,
      200,
      'strict'
    ),
    (
      'St Pauls High School - Narapally',
      'kgmid-1pv2v0qs9',
      'Phase-1, Venkatadri Township, Korremula Rd, Narepally',
      'Medchal-Malkajgiri',
      17.413200,
      78.636500,
      200,
      'strict'
    ),
    (
      'Sri Chaitanya Group of School - Narapally',
      'hsg-sc-narapally',
      'Warangal Hwy / Annojiguda-Narapally Stretch, Narepally',
      'Medchal-Malkajgiri',
      17.415800,
      78.633400,
      200,
      'strict'
    ),
    (
      'Sai Vikas High School - Uppal',
      'kgmid-11h5g9nzn2',
      'Hanumasai Nagar, Vijayapuri Colony, Uppal',
      'Medchal-Malkajgiri',
      17.398200,
      78.558500,
      200,
      'strict'
    ),
    (
      'Sagar Grammar High School - Uppal',
      'kgmid-1ptzn41d1-b1',
      'Beside Kumar Sangam, Friends Colony, Uppal',
      'Medchal-Malkajgiri',
      17.402400,
      78.561200,
      200,
      'strict'
    ),
    (
      'Sagar Grammar High School - New Uppal - Branch 2',
      'kgmid-1ptzn41d1-b2',
      'New Bharat Nagar, Near KKR Function Hall, Beerappagadda, Uppal',
      'Medchal-Malkajgiri',
      17.405500,
      78.566800,
      200,
      'strict'
    ),
    (
      'Sri Chaitanya Group of Schools - Parvathapur',
      'kgmid-11y5fw3c1f',
      'H.No. 1, Peerzadiguda Rd, Ram Nagar Colony, Parvathapur, Medipally',
      'Medchal-Malkajgiri',
      17.394300,
      78.609400,
      200,
      'strict'
    ),
    (
      'Ananda Jyothi High School - Medipalli',
      'kgmid-11pzhhjyct',
      'Bheem Reddy Nagar, Mallikarjuna Nagar, Boduppal / Medipally',
      'Medchal-Malkajgiri',
      17.412100,
      78.587200,
      200,
      'strict'
    ),
    (
      'SV Model School - Uppal',
      'kgmid-1ptxlz57d',
      'Near Chilkanagar Bus Stop, Chiluka Nagar Main Rd, Uppal',
      'Medchal-Malkajgiri',
      17.406200,
      78.569500,
      200,
      'strict'
    ),
    (
      'Sri Ramakrishna Vidyaniketan High School',
      'kgmid-11ckr5vmgg',
      'New Sainathpuram, Laxmi Nagar Colony, Old Safilguda / A.S. Rao Nagar',
      'Medchal-Malkajgiri',
      17.468500,
      78.544200,
      200,
      'strict'
    ),
    (
      'Skanda International School - Kachivan Singaram',
      'kgmid-11m6p5vdmc',
      '2-63, Kachavani Singaram, Peerzadiguda, Ghatkesar Mandal',
      'Medchal-Malkajgiri',
      17.409200,
      78.627500,
      200,
      'strict'
    ),
    (
      'Sundeep Takshashila School - Ramnagar',
      'hsg-sundeep-ramnagar',
      '1-7-1002/38/A/3, Opp. SBH Lane, Zamistanpur, Ramnagar',
      'Hyderabad',
      17.410500,
      78.510200,
      200,
      'strict'
    ),
    (
      'Blooming Buds High School - Musheerabad',
      'kgmid-11t_gwnp3z',
      'Opp. G N Garden Function Hall, Bapuji Nagar, Gangaputra Colony, Musheerabad',
      'Hyderabad',
      17.416800,
      78.503400,
      200,
      'strict'
    ),
    (
      'Krishnaveni Group of School - Narapally',
      'hsg-krishnaveni-narapally',
      'Peerzadiguda Rd / Narapally-Medipally Corridor',
      'Medchal-Malkajgiri',
      17.393400,
      78.599800,
      200,
      'strict'
    ),
    (
      'Leader''s Hostel (Testing Campus - Vellanur)',
      'kgmid-11x7kqs2_p',
      'Alamadhi Rd, Balasubramani Nagar, Vellanur, Tamil Nadu 600055 (Plus Code: 54P4+67V, Adj. Vel Tech)',
      'Tiruvallur',
      13.185613,
      80.105672,
      200,
      'strict'
    )
) AS v(name, place_id, address, district, latitude, longitude, radius_meters, geofence_mode)
WHERE NOT EXISTS (
  SELECT 1 FROM public.schools s WHERE s.name = v.name
);
