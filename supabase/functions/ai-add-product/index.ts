import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// CORS Headers
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS, PUT, DELETE",
};

// Environment variables
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
const GEMINI_API_URL =
  "https://generativelanguage.googleapis.com/v1/models/gemini-pro:generateContent";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

// Call Gemini AI for descriptions
async function callGemini(prompt: string): Promise<string> {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY not configured");
  }

  const response = await fetch(`${GEMINI_API_URL}?key=${GEMINI_API_KEY}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: prompt,
            },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error?.message || "Gemini API Error");
  }

  const data = await response.json();
  return data.candidates[0].content.parts[0].text;
}

// Generate slug from product name
function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\w\u0600-\u06FF-]+/g, "")
    .trim();
}

// Find category for subcategory
async function findCategoryForSubcategory(
  subcategoryName: string,
  supabaseClient: any
): Promise<string> {
  try {
    const { data, error } = await supabaseClient
      .from("subcategories")
      .select("category")
      .ilike("name_ar", `%${subcategoryName}%`)
      .limit(1);

    if (!error && data && data.length > 0) {
      return data[0].category || "uncategorized";
    }
  } catch (err) {
    console.error("Error finding category:", err);
  }

  return "uncategorized";
}

// Find subcategory ID by name
async function findSubcategoryId(
  subcategoryName: string,
  supabaseClient: any
): Promise<string | null> {
  try {
    const { data, error } = await supabaseClient
      .from("subcategories")
      .select("id")
      .ilike("name_ar", `%${subcategoryName}%`)
      .limit(1);

    if (!error && data && data.length > 0) {
      return data[0].id;
    }
  } catch (err) {
    console.error("Error finding subcategory ID:", err);
  }

  return null;
}

// Generate descriptions via Gemini
async function generateDescriptions(
  productName: string
): Promise<{ name_en: string; description_ar: string; description_en: string }> {
  try {
    const prompt = `You are a professional product description writer for Iraqi e-commerce.

Product Name (Arabic): ${productName}

IMPORTANT RULES:
- Do NOT guess, calculate, or generate prices
- Do NOT use SAR (Saudi Riyal)
- Currency = Iraqi Dinar (IQD)
- Create professional, engaging descriptions
- Return ONLY valid JSON

Return exactly this JSON format (no markdown, no extra text):
{
  "name_en": "English product name (max 160 chars)",
  "description_ar": "Professional Arabic description (2-3 sentences)",
  "description_en": "Professional English description (2-3 sentences)"
}`;

    const response = await callGemini(prompt);
    
    // Clean response - remove markdown code blocks if present
    let cleaned = response
      .replace(/```json\n?/g, "")
      .replace(/```\n?/g, "")
      .trim();

    const data = JSON.parse(cleaned);

    return {
      name_en: (data.name_en || productName).substring(0, 160),
      description_ar: data.description_ar || `منتج: ${productName}`,
      description_en: data.description_en || `Product: ${productName}`,
    };
  } catch (error) {
    console.error("AI generation error:", error);
    return {
      name_en: productName.substring(0, 160),
      description_ar: `منتج: ${productName}`,
      description_en: `Product: ${productName}`,
    };
  }
}

// Validate and process product row
function validateProductRow(row: any, index: number): { valid: boolean; error?: string; product?: any } {
  // Required fields
  const productName = String(row.product_name || row["Product Name"] || "").trim();
  const price = row.price || row.Price || null;
  const quantity = row.quantity || row.Quantity || row.stock || row.Stock || null;
  const mainImage = row.main_image || row["Main Image"] || row.image || row.Image || null;
  const subcategory = row.subcategory || row.Subcategory || row.category || row.Category || null;
  const storeName = String(row.main_store_name || row["Store Name"] || row.store || row.Store || "متجر افتراضي").trim();

  // Validate required fields
  if (!productName) {
    return { valid: false, error: `Row ${index + 1}: product_name is required` };
  }

  if (price === null || price === "" || isNaN(Number(price))) {
    return { valid: false, error: `Row ${index + 1}: price is required and must be a number` };
  }

  if (quantity === null || quantity === "" || isNaN(Number(quantity))) {
    return { valid: false, error: `Row ${index + 1}: quantity is required and must be a number` };
  }

  if (!mainImage) {
    return { valid: false, error: `Row ${index + 1}: main_image is required` };
  }

  if (!subcategory) {
    return { valid: false, error: `Row ${index + 1}: subcategory is required` };
  }

  // Parse gallery (optional)
  const gallery = row.gallery || row.Gallery || "";
  const galleryUrls = gallery
    ? String(gallery)
        .split(",")
        .map((url: string) => url.trim())
        .filter((url: string) => url)
    : [];

  return {
    valid: true,
    product: {
      product_name: productName,
      price: Number(price),
      quantity: Number(quantity),
      main_image: String(mainImage).trim(),
      gallery: galleryUrls,
      subcategory: String(subcategory).trim(),
      main_store_name: storeName,
    },
  };
}

// Process bulk import
async function processBulkImport(
  rows: any[],
  supabaseClient: any
): Promise<any> {
  const errors: string[] = [];
  const productsToInsert = [];
  let validationFailedCount = 0;

  // Step 1: Validate all rows and prepare products for insertion
  for (let i = 0; i < rows.length; i++) {
    try {
      const validation = validateProductRow(rows[i], i);

      if (!validation.valid) {
        validationFailedCount++;
        if (validation.error) {
          errors.push(validation.error);
        }
        continue;
      }

      const row = validation.product!;

      // Find category from subcategory
      const category = await findCategoryForSubcategory(
        row.subcategory,
        supabaseClient
      );

      // Find subcategory ID
      const subcategoryId = await findSubcategoryId(
        row.subcategory,
        supabaseClient
      );

      // Generate descriptions
      const descriptions = await generateDescriptions(row.product_name);

      // Create product object with import defaults
      const product = {
        name: descriptions.name_en,
        name_en: descriptions.name_en,
        description: descriptions.description_en,
        description_ar: descriptions.description_ar,
        price: row.price,
        discounted_price: null,
        stock: row.quantity,
        category: category,
        subcategory_id: subcategoryId,
        published: false, // Always draft on import
        is_discounted: false, // No discount on import
        discounted_quantity: 0, // No discounted quantity on import
        main_image_url: row.main_image,
        image_1: row.gallery[0] || null,
        image_2: row.gallery[1] || null,
        image_3: row.gallery[2] || null,
        slug: generateSlug(descriptions.name_en),
        url_name: generateSlug(descriptions.name_en),
        is_featured: false,
        is_popular: false,
        barcode: `BULK-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        main_store_name: row.main_store_name,
      };

      productsToInsert.push(product);
    } catch (error) {
      validationFailedCount++;
      errors.push(
        `Row ${i + 1}: ${error instanceof Error ? error.message : "Unknown error"}`
      );
    }
  }

  // Step 2: Insert all valid products into database
  let insertedCount = 0;
  if (productsToInsert.length > 0) {
    try {
      const { error: insertError } = await supabaseClient
        .from("products")
        .insert(productsToInsert);

      if (insertError) {
        throw new Error(`Database insert error: ${insertError.message}`);
      }

      insertedCount = productsToInsert.length;
    } catch (error) {
      throw new Error(
        `Failed to insert products: ${error instanceof Error ? error.message : "Unknown error"}`
      );
    }
  }

  return {
    success: true,
    inserted: insertedCount,
    failed: validationFailedCount,
    errors: errors,
    message:
      insertedCount > 0
        ? `Successfully imported ${insertedCount} products`
        : "No products were imported",
  };
}

serve(async (req) => {
  // Handle CORS
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Only accept POST with JSON
    if (req.method !== "POST") {
      console.error(`Invalid method: ${req.method}`);
      return new Response(
        JSON.stringify({
          success: false,
          error: "Only POST requests are accepted",
        }),
        {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 405,
        }
      );
    }

    // Parse JSON from request body
    let body;
    try {
      body = await req.json();
    } catch (parseError) {
      const parseMsg = parseError instanceof Error ? parseError.message : "Unknown error";
      console.error(`JSON Parse Error: ${parseMsg}`);
      return new Response(
        JSON.stringify({
          success: false,
          error: `Invalid JSON: ${parseMsg}`,
        }),
        {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 400,
        }
      );
    }

    // Validate rows array
    const rows = body.rows;
    if (!Array.isArray(rows)) {
      console.error("Request body missing 'rows' array or rows is not an array");
      return new Response(
        JSON.stringify({
          success: false,
          error: "Request must contain 'rows' array",
        }),
        {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 400,
        }
      );
    }

    if (rows.length === 0) {
      console.error("Rows array is empty");
      return new Response(
        JSON.stringify({
          success: false,
          error: "rows array is empty",
        }),
        {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 400,
        }
      );
    }

    console.log(`Processing ${rows.length} rows for bulk import`);

    // Validate environment variables
    if (!SUPABASE_URL) {
      console.error("SUPABASE_URL environment variable is missing");
      throw new Error("Server configuration error: SUPABASE_URL not set");
    }

    if (!SUPABASE_SERVICE_KEY) {
      console.error("SUPABASE_SERVICE_KEY environment variable is missing");
      throw new Error("Server configuration error: SUPABASE_SERVICE_KEY not set");
    }

    // Initialize Supabase client with SERVICE ROLE key
    const supabaseClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

    // Process bulk import
    const result = await processBulkImport(rows, supabaseClient);

    console.log(`Import result: ${result.success ? "SUCCESS" : "FAILED"} - Inserted: ${result.inserted}, Failed: ${result.failed}`);

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });
  } catch (error) {
    console.error("Function Error:", error);

    const errorMsg = error instanceof Error ? error.message : "Unknown error";
    const errorResponse = {
      success: false,
      error: errorMsg,
      inserted: 0,
      failed: 0,
      errors: [errorMsg],
    };

    return new Response(JSON.stringify(errorResponse), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
