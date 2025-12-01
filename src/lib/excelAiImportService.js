/**
 * Excel AI Import Service
 *
 * Frontend-only file upload to Supabase Edge Functions
 * No XLSX library - parsing happens server-side
 *
 * Flow:
 * 1. uploadExcelFile(file) → sends to /excel-import edge function
 * 2. Edge function parses Excel and returns rows
 * 3. processExcelRowsWithAI(rows) → sends to /ai-add-product for AI enhancement
 * 4. insertProductsToDatabase() → inserts into Supabase
 */

import { generateRandomBarcode } from './utils.js';

/**
 * Upload Excel file to server for parsing
 * @param {File} file - The Excel file (.xlsx or .xls)
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Array>} Array of parsed rows from Excel
 */
export const uploadExcelFile = async (file, onProgress) => {
  try {
    if (!file) {
      throw new Error('لم يتم اختيار ملف');
    }

    if (onProgress) {
      onProgress(`📤 جاري رفع الملف: ${file.name}...`, 'loading');
    }

    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch(
      'https://ykyzviqwscrjjkucorlp.supabase.co/functions/v1/excel-import',
      {
        method: 'POST',
        body: formData,
      }
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `خطأ من الخادم: ${response.statusText}`);
    }

    const result = await response.json();

    if (!result.rows || !Array.isArray(result.rows)) {
      throw new Error('البيانات المرجعة من الخادم غير صحيحة');
    }

    if (result.rows.length === 0) {
      throw new Error('الملف فارغ أو لا يحتوي على بيانات');
    }

    if (onProgress) {
      onProgress(`✓ تم رفع وقراءة ${result.rows.length} صف من الملف`, 'success');
    }

    return result.rows;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'خطأ في رفع الملف';
    if (onProgress) {
      onProgress(`❌ خطأ: ${errorMsg}`, 'error');
    }
    throw error;
  }
};

/**
 * Process products with AI for enhancement
 * Products are inserted by the edge function directly
 * @param {Array} rows - Raw rows from Excel
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Object>} Result from AI processing with insertion status
 */
export const processExcelRowsWithAI = async (rows, onProgress) => {
  try {
    if (!rows || rows.length === 0) {
      throw new Error('لا توجد بيانات للمعالجة');
    }

    if (onProgress) {
      onProgress('🤖 جاري معالجة البيانات بالذكاء الاصطناعي...', 'loading');
    }

    const response = await fetch(
      'https://ykyzviqwscrjjkucorlp.supabase.co/functions/v1/ai-add-product',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rows }),
      }
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `خطأ من الخادم: ${response.statusText}`);
    }

    const result = await response.json();

    if (!result.success && result.error) {
      throw new Error(result.error);
    }

    if (onProgress && result.success) {
      onProgress(`✓ تمت معالجة ${result.inserted} منتج بنجاح بالذكاء الاصطناعي`, 'success');
    }

    return result;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'خطأ في معالجة البيانات';
    if (onProgress) {
      onProgress(`❌ خطأ: ${errorMsg}`, 'error');
    }
    throw error;
  }
};

/**
 * Return AI processing result (products already inserted by edge function)
 * @param {Array} aiResult - Result from AI processing
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Object>} Result object
 */
export const insertProductsToDatabase = async (aiResult, onProgress) => {
  try {
    if (!aiResult) {
      throw new Error('لم يتم استلام نتيجة من خدمة الذكاء الاصطناعي');
    }

    if (!aiResult.success) {
      throw new Error(aiResult.error || 'فشلت معالجة المنتجات');
    }

    if (onProgress) {
      onProgress(`✓ تم استيراد ${aiResult.inserted} منتج بنجاح!`, 'success');
    }

    if (aiResult.errors && aiResult.errors.length > 0) {
      aiResult.errors.forEach((err) => {
        if (onProgress) {
          onProgress(`⚠️ ${err}`, 'warning');
        }
      });
    }

    return {
      success: true,
      inserted: aiResult.inserted,
      failed: aiResult.failed,
      message: aiResult.message || `تم استيراد ${aiResult.inserted} منتج بنجاح`,
      errors: aiResult.errors || [],
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'خطأ في معالجة النتيجة';
    if (onProgress) {
      onProgress(`❌ خطأ: ${errorMsg}`, 'error');
    }
    throw error;
  }
};

/**
 * Complete import workflow: Upload -> Process with AI
 * @param {File} file - Excel file
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Object>} Complete result
 */
export const completeExcelAiImport = async (file, onProgress) => {
  try {
    const rows = await uploadExcelFile(file, onProgress);
    const aiResult = await processExcelRowsWithAI(rows, onProgress);
    const insertResult = await insertProductsToDatabase(aiResult, onProgress);

    return insertResult;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'خطأ غير متوقع';
    if (onProgress) {
      onProgress(`❌ فشل الاستيراد: ${errorMsg}`, 'error');
    }

    return {
      success: false,
      error: errorMsg,
      message: '',
      inserted: 0,
      failed: 0,
      errors: [],
    };
  }
};

export default {
  uploadExcelFile,
  processExcelRowsWithAI,
  insertProductsToDatabase,
  completeExcelAiImport,
};
