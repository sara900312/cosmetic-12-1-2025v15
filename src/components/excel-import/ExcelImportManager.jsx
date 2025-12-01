import React, { useState, useCallback } from 'react';
import {
  Upload,
  Eye,
  CheckCircle,
  AlertCircle,
  Loader,
  ChevronRight,
  X,
  Download,
  RotateCcw,
} from 'lucide-react';

// ============================================================================
// CONFIGURATION
// ============================================================================

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://ykyzviqwscrjjkucorlp.supabase.co';
const EXCEL_IMPORT_FUNCTION = `${SUPABASE_URL}/functions/v1/excel-import`;
const AI_ADD_PRODUCT_FUNCTION = `${SUPABASE_URL}/functions/v1/ai-add-product`;
const INSERT_PRODUCT_FUNCTION = `${SUPABASE_URL}/functions/v1/insert-product`;
const MAX_CONCURRENT_INSERTS = 5;
const SUPPORTED_FORMATS = ['.xlsx', '.xls'];
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Map over items with controlled concurrency
 * @param {Array} items - Items to process
 * @param {Function} fn - Async function to apply to each item
 * @param {Number} concurrency - Max concurrent operations
 * @returns {Promise<Array>} Results array
 */
const mapWithConcurrency = async (items, fn, concurrency = MAX_CONCURRENT_INSERTS) => {
  const results = [];
  const queue = [...items];
  const executing = [];

  const enqueue = async (item, index) => {
    const promise = Promise.resolve()
      .then(() => fn(item, index))
      .then((result) => {
        results[index] = { success: true, data: result };
      })
      .catch((error) => {
        results[index] = { success: false, error: error.message, item };
      })
      .finally(() => {
        executing.splice(executing.indexOf(promise), 1);
      });

    results[index] = { success: null, pending: true };
    executing.push(promise);

    if (executing.length >= concurrency) {
      await Promise.race(executing);
    }

    return promise;
  };

  for (let i = 0; i < items.length; i++) {
    enqueue(queue[i], i);
  }

  await Promise.all(executing);
  return results;
};

/**
 * Placeholder AI processing function
 * User should replace this with actual AI logic
 */
const aiProcessRow = (row) => {
  // This is a placeholder - replace with your actual AI logic
  return {
    ...row,
    processed_at: new Date().toISOString(),
    ai_confidence: 0.95,
  };
};

/**
 * Upload Excel file to excel-import edge function
 */
const uploadExcelFile = async (file) => {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(EXCEL_IMPORT_FUNCTION, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Upload failed' }));
    throw new Error(error.error || `Upload error: ${response.statusText}`);
  }

  return response.json();
};

/**
 * Send rows to ai-add-product edge function for cleaning
 */
const processRowsWithAI = async (rows) => {
  const response = await fetch(AI_ADD_PRODUCT_FUNCTION, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rows }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Processing failed' }));
    throw new Error(error.error || `Processing error: ${response.statusText}`);
  }

  return response.json();
};

/**
 * Insert a single product via insert-product edge function
 */
const insertProduct = async (product) => {
  const response = await fetch(INSERT_PRODUCT_FUNCTION, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ product }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Insert failed' }));
    throw new Error(error.error || `Insert error: ${response.statusText}`);
  }

  return response.json();
};

/**
 * Download failed rows as JSON for debugging
 */
const downloadFailedRows = (failedRows) => {
  const dataStr = JSON.stringify(failedRows, null, 2);
  const dataBlob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(dataBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `failed-rows-${Date.now()}.json`;
  link.click();
  URL.revokeObjectURL(url);
};

// ============================================================================
// MAIN COMPONENT
// ============================================================================

const ExcelImportManager = ({ onImportComplete }) => {
  // State Management
  const [step, setStep] = useState('upload'); // 'upload' | 'preview' | 'insert' | 'complete'
  const [file, setFile] = useState(null);
  const [rawRows, setRawRows] = useState([]);
  const [cleanedRows, setCleanedRows] = useState([]);
  const [failedRows, setFailedRows] = useState([]);

  // Progress & Status
  const [loading, setLoading] = useState(false);
  const [insertProgress, setInsertProgress] = useState({ success: 0, failed: 0, total: 0 });
  const [error, setError] = useState(null);
  const [insertErrors, setInsertErrors] = useState([]);

  // UI State
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [showFailedDetails, setShowFailedDetails] = useState(false);

  // ========================================================================
  // STEP 1: UPLOAD & EXTRACT
  // ========================================================================

  const handleFileSelect = useCallback((e) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    const isValidFormat = SUPPORTED_FORMATS.some((fmt) =>
      selectedFile.name.toLowerCase().endsWith(fmt)
    );
    const isValidSize = selectedFile.size <= MAX_FILE_SIZE;

    if (!isValidFormat) {
      setError(`Invalid format. Supported: ${SUPPORTED_FORMATS.join(', ')}`);
      return;
    }

    if (!isValidSize) {
      setError(`File too large. Maximum: 10 MB`);
      return;
    }

    setFile(selectedFile);
    setError(null);
  }, []);

  const handleUploadAndExtract = useCallback(async () => {
    if (!file) {
      setError('Please select a file');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const result = await uploadExcelFile(file);

      if (!result.success || !Array.isArray(result.rows)) {
        throw new Error(result.error || 'Invalid response format');
      }

      if (result.rows.length === 0) {
        throw new Error('No data found in Excel file');
      }

      setRawRows(result.rows);
      setStep('preview');
    } catch (err) {
      setError(err.message || 'Failed to upload Excel file');
    } finally {
      setLoading(false);
    }
  }, [file]);

  // ========================================================================
  // STEP 2: REVIEW & CLEAN
  // ========================================================================

  const handleReviewAndClean = useCallback(async () => {
    if (rawRows.length === 0) {
      setError('No rows to process');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const result = await processRowsWithAI(rawRows);

      if (!result.success || !Array.isArray(result.rows)) {
        throw new Error(result.error || 'Invalid response format');
      }

      setCleanedRows(result.rows);
      setStep('insert');
    } catch (err) {
      setError(err.message || 'Failed to process rows');
    } finally {
      setLoading(false);
    }
  }, [rawRows]);

  // ========================================================================
  // STEP 3: INSERT INTO DATABASE
  // ========================================================================

  const handleInsertProducts = useCallback(async () => {
    if (cleanedRows.length === 0) {
      setError('No rows to insert');
      return;
    }

    setLoading(true);
    setError(null);
    setInsertErrors([]);
    setFailedRows([]);

    try {
      const insertFn = async (row, index) => {
        // Apply browser-side AI processing
        const processedRow = aiProcessRow(row);

        // Insert via edge function
        const result = await insertProduct(processedRow);

        if (!result.success) {
          throw new Error(result.error || 'Insert failed');
        }

        // Update progress
        setInsertProgress((prev) => ({
          ...prev,
          success: prev.success + 1,
          total: prev.total + 1,
        }));

        return result;
      };

      const results = await mapWithConcurrency(
        cleanedRows,
        insertFn,
        MAX_CONCURRENT_INSERTS
      );

      // Process results
      const failed = [];
      const errors = [];

      results.forEach((result, index) => {
        if (!result.success) {
          failed.push({ index, row: result.item, error: result.error });
          errors.push(`Row ${index + 1}: ${result.error}`);
          setInsertProgress((prev) => ({
            ...prev,
            failed: prev.failed + 1,
            total: prev.total + 1,
          }));
        }
      });

      setFailedRows(failed);
      setInsertErrors(errors);
      setStep('complete');

      if (onImportComplete) {
        onImportComplete({
          success: insertProgress.success + (cleanedRows.length - failed.length),
          failed: failed.length,
          total: cleanedRows.length,
        });
      }
    } catch (err) {
      setError(err.message || 'Failed to insert products');
    } finally {
      setLoading(false);
    }
  }, [cleanedRows, onImportComplete, insertProgress.success]);

  // ========================================================================
  // RESET FLOW
  // ========================================================================

  const handleReset = useCallback(() => {
    setStep('upload');
    setFile(null);
    setRawRows([]);
    setCleanedRows([]);
    setFailedRows([]);
    setError(null);
    setInsertErrors([]);
    setInsertProgress({ success: 0, failed: 0, total: 0 });
    setPreviewExpanded(false);
    setShowFailedDetails(false);
  }, []);

  // ========================================================================
  // RENDER: STEP INDICATOR
  // ========================================================================

  const renderStepIndicator = () => (
    <div className="flex items-center justify-between mb-8">
      {['upload', 'preview', 'insert', 'complete'].map((s, idx) => (
        <React.Fragment key={s}>
          <div
            className={`flex flex-col items-center ${
              step === s ? 'opacity-100' : 'opacity-60'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold ${
                ['upload', 'preview', 'insert', 'complete'].indexOf(step) >= idx
                  ? 'bg-purple-600 text-white'
                  : 'bg-gray-300 text-gray-600'
              }`}
            >
              {idx + 1}
            </div>
            <span className="text-xs mt-2 text-gray-600">
              {s === 'upload' && 'Upload'}
              {s === 'preview' && 'Review'}
              {s === 'insert' && 'Insert'}
              {s === 'complete' && 'Done'}
            </span>
          </div>
          {idx < 3 && (
            <div
              className={`flex-1 h-1 mx-2 ${
                ['upload', 'preview', 'insert', 'complete'].indexOf(step) > idx
                  ? 'bg-purple-600'
                  : 'bg-gray-300'
              }`}
            />
          )}
        </React.Fragment>
      ))}
    </div>
  );

  // ========================================================================
  // RENDER: STEP 1 - UPLOAD
  // ========================================================================

  const renderUploadStep = () => (
    <div className="space-y-6">
      <div className="bg-gradient-to-br from-purple-50 to-blue-50 border-2 border-dashed border-purple-300 rounded-xl p-8 text-center">
        <Upload className="w-12 h-12 text-purple-600 mx-auto mb-4" />
        <h3 className="text-lg font-bold text-gray-800 mb-2">Upload Excel File</h3>
        <p className="text-gray-600 mb-6">
          Supported formats: {SUPPORTED_FORMATS.join(', ')} • Max size: 10 MB
        </p>

        <label className="inline-block">
          <input
            type="file"
            accept={SUPPORTED_FORMATS.join(',')}
            onChange={handleFileSelect}
            disabled={loading}
            className="hidden"
          />
          <span className="inline-block bg-purple-600 hover:bg-purple-700 text-white font-bold py-3 px-6 rounded-lg cursor-pointer transition-all disabled:opacity-60 disabled:cursor-not-allowed">
            {file ? '✓ File Selected' : 'Choose File'}
          </span>
        </label>

        {file && (
          <div className="mt-4 text-sm text-gray-700">
            Selected: <strong>{file.name}</strong> ({(file.size / 1024).toFixed(2)} KB)
          </div>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
          <div>
            <h4 className="font-bold text-red-800">Error</h4>
            <p className="text-red-700 text-sm mt-1">{error}</p>
          </div>
        </div>
      )}

      <button
        onClick={handleUploadAndExtract}
        disabled={!file || loading}
        className="w-full bg-purple-600 hover:bg-purple-700 disabled:bg-gray-400 text-white font-bold py-3 px-6 rounded-lg transition-all flex items-center justify-center gap-2"
      >
        {loading ? (
          <>
            <Loader className="w-5 h-5 animate-spin" />
            Uploading & Extracting...
          </>
        ) : (
          <>
            <Upload className="w-5 h-5" />
            Extract Rows from Excel
          </>
        )}
      </button>
    </div>
  );

  // ========================================================================
  // RENDER: STEP 2 - PREVIEW
  // ========================================================================

  const renderPreviewStep = () => (
    <div className="space-y-6">
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 flex items-start gap-3">
        <Eye className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
        <div>
          <h4 className="font-bold text-blue-800">Preview Data</h4>
          <p className="text-blue-700 text-sm mt-1">
            Found {rawRows.length} rows. Click to review before processing.
          </p>
        </div>
      </div>

      {/* Raw Data Preview */}
      <div className="border rounded-lg">
        <button
          onClick={() => setPreviewExpanded(!previewExpanded)}
          className="w-full bg-gray-100 hover:bg-gray-200 p-4 flex items-center justify-between font-bold text-gray-800 transition-all"
        >
          <span>Raw Data ({rawRows.length} rows)</span>
          <ChevronRight
            className={`w-5 h-5 transition-transform ${previewExpanded ? 'rotate-90' : ''}`}
          />
        </button>

        {previewExpanded && (
          <div className="p-4 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-gray-100">
                  {Object.keys(rawRows[0] || {}).map((key) => (
                    <th key={key} className="border p-2 text-left font-bold text-gray-700">
                      {key}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rawRows.slice(0, 10).map((row, idx) => (
                  <tr key={idx} className={idx % 2 === 0 ? 'bg-gray-50' : 'bg-white'}>
                    {Object.values(row).map((val, i) => (
                      <td key={i} className="border p-2 text-gray-700">
                        {String(val).substring(0, 50)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {rawRows.length > 10 && (
              <p className="text-xs text-gray-500 mt-2 italic">
                ... and {rawRows.length - 10} more rows
              </p>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
          <div>
            <h4 className="font-bold text-red-800">Error</h4>
            <p className="text-red-700 text-sm mt-1">{error}</p>
          </div>
        </div>
      )}

      <div className="flex gap-3">
        <button
          onClick={() => setStep('upload')}
          disabled={loading}
          className="flex-1 bg-gray-200 hover:bg-gray-300 disabled:bg-gray-100 text-gray-800 font-bold py-3 px-6 rounded-lg transition-all"
        >
          ← Back
        </button>
        <button
          onClick={handleReviewAndClean}
          disabled={loading}
          className="flex-1 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-400 text-white font-bold py-3 px-6 rounded-lg transition-all flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <Loader className="w-5 h-5 animate-spin" />
              Processing with AI...
            </>
          ) : (
            <>
              <CheckCircle className="w-5 h-5" />
              Clean & Process Rows
            </>
          )}
        </button>
      </div>
    </div>
  );

  // ========================================================================
  // RENDER: STEP 3 - INSERT
  // ========================================================================

  const renderInsertStep = () => (
    <div className="space-y-6">
      <div className="bg-green-50 border border-green-200 rounded-lg p-4 flex items-start gap-3">
        <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
        <div>
          <h4 className="font-bold text-green-800">Ready to Insert</h4>
          <p className="text-green-700 text-sm mt-1">
            {cleanedRows.length} rows are ready to be inserted into the database.
          </p>
        </div>
      </div>

      {/* Cleaned Data Preview */}
      <div className="border rounded-lg">
        <button
          onClick={() => setPreviewExpanded(!previewExpanded)}
          className="w-full bg-gray-100 hover:bg-gray-200 p-4 flex items-center justify-between font-bold text-gray-800 transition-all"
        >
          <span>Cleaned Data ({cleanedRows.length} rows)</span>
          <ChevronRight
            className={`w-5 h-5 transition-transform ${previewExpanded ? 'rotate-90' : ''}`}
          />
        </button>

        {previewExpanded && (
          <div className="p-4 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-gray-100">
                  {Object.keys(cleanedRows[0] || {}).map((key) => (
                    <th key={key} className="border p-2 text-left font-bold text-gray-700">
                      {key}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cleanedRows.slice(0, 10).map((row, idx) => (
                  <tr key={idx} className={idx % 2 === 0 ? 'bg-gray-50' : 'bg-white'}>
                    {Object.values(row).map((val, i) => (
                      <td key={i} className="border p-2 text-gray-700">
                        {String(val).substring(0, 50)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {cleanedRows.length > 10 && (
              <p className="text-xs text-gray-500 mt-2 italic">
                ... and {cleanedRows.length - 10} more rows
              </p>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
          <div>
            <h4 className="font-bold text-red-800">Error</h4>
            <p className="text-red-700 text-sm mt-1">{error}</p>
          </div>
        </div>
      )}

      <div className="flex gap-3">
        <button
          onClick={() => setStep('preview')}
          disabled={loading}
          className="flex-1 bg-gray-200 hover:bg-gray-300 disabled:bg-gray-100 text-gray-800 font-bold py-3 px-6 rounded-lg transition-all"
        >
          ← Back
        </button>
        <button
          onClick={handleInsertProducts}
          disabled={loading}
          className="flex-1 bg-green-600 hover:bg-green-700 disabled:bg-gray-400 text-white font-bold py-3 px-6 rounded-lg transition-all flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <Loader className="w-5 h-5 animate-spin" />
              Inserting...
            </>
          ) : (
            <>
              <CheckCircle className="w-5 h-5" />
              Insert Products into Database
            </>
          )}
        </button>
      </div>
    </div>
  );

  // ========================================================================
  // RENDER: STEP 4 - COMPLETE
  // ========================================================================

  const renderCompleteStep = () => (
    <div className="space-y-6">
      {failedRows.length === 0 ? (
        <div className="bg-green-50 border-2 border-green-300 rounded-xl p-8 text-center">
          <CheckCircle className="w-16 h-16 text-green-600 mx-auto mb-4" />
          <h3 className="text-2xl font-bold text-green-800 mb-2">Import Successful!</h3>
          <p className="text-green-700 mb-6">
            All {cleanedRows.length} products have been inserted into the database.
          </p>
        </div>
      ) : (
        <div className="bg-yellow-50 border-2 border-yellow-300 rounded-xl p-8 text-center">
          <AlertCircle className="w-16 h-16 text-yellow-600 mx-auto mb-4" />
          <h3 className="text-2xl font-bold text-yellow-800 mb-2">Import Completed with Errors</h3>
          <p className="text-yellow-700 mb-6">
            {insertProgress.success} products inserted, {failedRows.length} failed.
          </p>
        </div>
      )}

      {/* Progress Summary */}
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-green-50 border border-green-200 rounded-lg p-4 text-center">
          <div className="text-2xl font-bold text-green-600">{insertProgress.success}</div>
          <div className="text-xs text-gray-600 mt-1">Successful</div>
        </div>
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-center">
          <div className="text-2xl font-bold text-red-600">{failedRows.length}</div>
          <div className="text-xs text-gray-600 mt-1">Failed</div>
        </div>
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 text-center">
          <div className="text-2xl font-bold text-blue-600">{cleanedRows.length}</div>
          <div className="text-xs text-gray-600 mt-1">Total</div>
        </div>
      </div>

      {/* Failed Rows Details */}
      {failedRows.length > 0 && (
        <div className="border rounded-lg overflow-hidden">
          <button
            onClick={() => setShowFailedDetails(!showFailedDetails)}
            className="w-full bg-red-100 hover:bg-red-200 p-4 flex items-center justify-between font-bold text-red-800 transition-all"
          >
            <span>Failed Rows ({failedRows.length})</span>
            <ChevronRight
              className={`w-5 h-5 transition-transform ${showFailedDetails ? 'rotate-90' : ''}`}
            />
          </button>

          {showFailedDetails && (
            <div className="p-4 bg-gray-50">
              <div className="space-y-2 mb-4 max-h-64 overflow-y-auto">
                {insertErrors.map((err, idx) => (
                  <div key={idx} className="text-xs text-red-700 bg-red-50 p-2 rounded border border-red-200">
                    {err}
                  </div>
                ))}
              </div>

              <button
                onClick={() => downloadFailedRows(failedRows)}
                className="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-2 px-4 rounded transition-all flex items-center justify-center gap-2 text-sm"
              >
                <Download className="w-4 h-4" />
                Download Failed Rows as JSON
              </button>
            </div>
          )}
        </div>
      )}

      {/* Action Buttons */}
      <button
        onClick={handleReset}
        className="w-full bg-purple-600 hover:bg-purple-700 text-white font-bold py-3 px-6 rounded-lg transition-all flex items-center justify-center gap-2"
      >
        <RotateCcw className="w-5 h-5" />
        Import Another File
      </button>
    </div>
  );

  // ========================================================================
  // MAIN RENDER
  // ========================================================================

  return (
    <div className="w-full max-w-4xl mx-auto p-6">
      <div className="bg-white rounded-xl shadow-lg p-8">
        {/* Header */}
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold text-gray-800 mb-2">Excel Import Manager</h1>
          <p className="text-gray-600">Upload, review, and import products in bulk</p>
        </div>

        {/* Step Indicator */}
        {renderStepIndicator()}

        {/* Content */}
        <div className="mt-8">
          {step === 'upload' && renderUploadStep()}
          {step === 'preview' && renderPreviewStep()}
          {step === 'insert' && renderInsertStep()}
          {step === 'complete' && renderCompleteStep()}
        </div>
      </div>
    </div>
  );
};

export default ExcelImportManager;
