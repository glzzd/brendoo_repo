import React, { useState, useEffect } from 'react';
import { Button } from '../ui/button';
import { ExternalLink, ChevronDown, ChevronUp } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../contexts/AuthContext';

const ScraperProductsInline = ({ scraperId }) => {
  const { token } = useAuth();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5001/api/v1';

  const fetchProducts = async () => {
    if (!isExpanded || products.length > 0) return;
    
    try {
      setLoading(true);
      const currentToken = token || localStorage.getItem('token');
      
      console.log('Fetching products for scraper:', scraperId);
      const response = await fetch(`${API_BASE_URL}/scrapers/${scraperId}/products?limit=100`, {
        headers: {
          'Authorization': `Bearer ${currentToken}`,
          'Content-Type': 'application/json'
        }
      });

      console.log('Response status:', response.status);
      const data = await response.json();
      console.log('Response data:', data);

      if (response.ok && data.success) {
        setProducts(data.data.products || []);
        console.log('Products set:', data.data.products?.length || 0);
      } else {
        console.error('API Error:', data.message);
        toast.error(data.message || 'Məhsullar yüklənərkən xəta baş verdi');
      }
    } catch (error) {
      console.error('Error fetching products:', error);
      toast.error('Məhsullar yüklənərkən xəta baş verdi');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    console.log('useEffect triggered, isExpanded:', isExpanded);
    fetchProducts();
  }, [isExpanded]);

  const handleToggle = () => {
    console.log('Toggle expanded clicked, current state:', isExpanded);
    console.log('Scraper ID:', scraperId);
    setIsExpanded(!isExpanded);
    if (!isExpanded) {
      fetchProducts();
    }
  };

  return (
    <div className="mt-4">
      <button
        onClick={handleToggle}
        className="flex items-center justify-between w-full p-3 bg-gray-50 hover:bg-gray-100 rounded-lg transition-colors"
      >
        <span className="font-medium text-gray-700">
          Məhsulları göstər
        </span>
        {isExpanded ? (
          <ChevronUp className="h-4 w-4 text-gray-500" />
        ) : (
          <ChevronDown className="h-4 w-4 text-gray-500" />
        )}
      </button>
      
      {isExpanded && (
        <div className="mt-2 border rounded-lg bg-white">
          {loading ? (
            <div className="p-4 text-center text-gray-500">
              Yüklənir...
            </div>
          ) : products.length === 0 ? (
            <div className="p-4 text-center text-gray-500">
              Heç bir məhsul tapılmadı
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {products.map((product, index) => (
                  <div
                    key={index}
                    className="bg-white border rounded-lg p-4 hover:shadow-md transition-shadow duration-200"
                  >
                    {/* Logo */}
                    <div className="flex justify-center mb-3">
                      {product.logo ? (
                        <img
                          src={product.logo}
                          alt={product.name}
                          className="h-12 w-auto object-contain"
                          onError={(e) => {
                            e.target.style.display = 'none';
                            e.target.nextSibling.style.display = 'flex';
                          }}
                        />
                      ) : null}
                      <div 
                        className="h-12 w-12 bg-gray-100 rounded-full flex items-center justify-center text-gray-400 font-bold text-lg"
                        style={{ display: product.logo ? 'none' : 'flex' }}
                      >
                        {product.name.charAt(0)}
                      </div>
                    </div>
                    
                    {/* Brand Name */}
                    <h5 className="font-semibold text-gray-900 text-center mb-3 text-sm">
                      {product.name}
                    </h5>
                    
                    {/* Action Button */}
                    {product.link && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => window.open(product.link, '_blank')}
                        className="w-full flex items-center justify-center gap-2 text-xs"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Səhifəyə get
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              
              {products.length > 0 && (
                <div className="mt-4 p-3 text-center bg-gray-50 rounded">
                  <span className="text-sm text-gray-600">
                    Cəmi {products.length} brend göstərilir
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ScraperProductsInline;